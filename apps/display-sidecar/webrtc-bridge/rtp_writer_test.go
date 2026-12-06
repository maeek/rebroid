package main

import (
	"bytes"
	"context"
	"testing"

	"github.com/pion/rtp"
	"github.com/pion/rtp/codecs"
)

type collectedRTP [][]byte

func (out *collectedRTP) WriteRTP(p *rtp.Packet) error {
	data, err := p.Marshal()
	if err == nil {
		*out = append(*out, data)
	}
	return err
}

// Compare the wire representation against Pion's original packetizer, including
// source timestamps, a fragmented IDR, and parameter sets held across NALs.
func TestMediaRTPMatchesPacketizer(t *testing.T) {
	config := []byte{0, 0, 1, 0x67, 0x42, 0xe0, 0x1f, 0, 0, 1, 0x68, 0xce, 6, 0xe2}
	largeNAL := append([]byte{0, 0, 1, 0x65}, bytes.Repeat([]byte{0x55}, 128*1024)...)
	largeDelta := bytes.Clone(largeNAL)
	largeDelta[3] = 0x41
	for _, kind := range []uint8{mediaKindAudio, mediaKindVideo} {
		var wire bytes.Buffer
		var actual collectedRTP
		var expected collectedRTP
		units := [][]byte{{0xf8, 0xff, 0xfe}, bytes.Repeat([]byte{1}, 2000), {0xf8}}
		var payloader rtp.Payloader = &codecs.OpusPayloader{}
		clock, pt, ssrc := audioClockRate, uint8(111), uint32(2)
		if kind == mediaKindVideo {
			units = [][]byte{largeNAL, {0x67, 0x42, 0x12, 0x1e}, {0x68, 0xab}, {0, 0, 1, 0x41, 0xef}, {0, 0, 1, 9, 0xf0}, largeDelta}
			payloader = &codecs.H264Payloader{}
			clock, pt, ssrc = videoClockRate, 96, 1
		}
		wire.Write(encodedMediaFrame(kind, 0, 0, mediaFlagConfig, config))
		for i, data := range units {
			var flags uint16
			if i == 0 {
				flags = mediaFlagKey
			}
			wire.Write(encodedMediaFrame(kind, uint32(i+1), uint64(i)*100_000, flags, data))
		}
		metrics := &bridgeMetrics{}
		ignore := func(stdoutMessage) {}
		var err error
		if kind == mediaKindAudio {
			err = streamOpus(context.Background(), &wire, &actual, metrics, &sourceTimeline{}, ignore)
		} else {
			err = streamH264(context.Background(), &wire, &actual, metrics, &videoRecovery{}, &sourceTimeline{}, ignore)
		}
		if err != nil || len(actual) == 0 {
			t.Fatalf("kind %d: packets=%d err=%v", kind, len(actual), err)
		}
		var first rtp.Packet
		if err := first.Unmarshal(actual[0]); err != nil {
			t.Fatal(err)
		}
		original := rtp.NewPacketizer(videoRTPMTU, pt, ssrc, payloader, rtp.NewFixedSequencer(first.SequenceNumber), uint32(clock))
		for i, data := range units {
			if i == 0 && kind == mediaKindVideo {
				data = append(bytes.Clone(config), data...)
			}
			for _, packet := range original.Packetize(data, 0) {
				packet.Timestamp = mediaRTPOrigin + uint32(uint64(i)*clock/10)
				if err := expected.WriteRTP(packet); err != nil {
					t.Fatal(err)
				}
			}
		}
		if len(actual) != len(expected) {
			t.Fatalf("kind %d: %d packets, want %d", kind, len(actual), len(expected))
		}
		for i := range actual {
			if !bytes.Equal(actual[i], expected[i]) {
				t.Fatalf("kind %d packet %d differed", kind, i)
			}
		}
	}
}

func TestCancelledPeerDiscardsBufferedAudio(t *testing.T) {
	var wire bytes.Buffer
	for i := range 2 {
		wire.Write(encodedMediaFrame(mediaKindAudio, uint32(i), uint64(i)*20_000, 0, []byte{0xf8}))
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var out collectedRTP
	err := streamOpus(ctx, &wire, &out, &bridgeMetrics{}, &sourceTimeline{}, func(stdoutMessage) { cancel() })
	if err != nil || len(out) != 1 {
		t.Fatalf("wrote %d packets across cancellation: %v", len(out), err)
	}
}

type cancellingTrack struct {
	writes      int
	cancelAfter int
	cancel      context.CancelFunc
}

func (track *cancellingTrack) WriteRTP(*rtp.Packet) error {
	track.writes++
	if track.writes == track.cancelAfter {
		track.cancel()
	}
	return nil
}

func TestClosingPeerDuringLargeFrameStopsAtNextBurst(t *testing.T) {
	config := []byte{0, 0, 1, 0x67, 0x42, 0xe0, 0x1f, 0, 0, 1, 0x68, 0xce, 6, 0xe2}
	for _, key := range []bool{true, false} {
		name, flags, nal := "delta", uint16(0), byte(0x41)
		if key {
			name, flags, nal = "keyframe", mediaFlagKey, 0x65
		}
		t.Run(name, func(t *testing.T) {
			input := bytes.NewBuffer(encodedMediaFrame(mediaKindVideo, 0, 0, mediaFlagConfig, config))
			completed := uint64(0)
			cancelAfter := videoBurstPackets
			if !key {
				// Bootstrap with a single IDR and its aggregated parameter sets.
				input.Write(encodedMediaFrame(mediaKindVideo, 1, 1, mediaFlagKey, []byte{0, 0, 1, 0x65, 1}))
				completed = 1
				cancelAfter += 2
			}
			large := append([]byte{0, 0, 1, nal}, bytes.Repeat([]byte{0x55}, 128*1024)...)
			input.Write(encodedMediaFrame(mediaKindVideo, 2, 16_668, flags, large))
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			track := &cancellingTrack{cancel: cancel, cancelAfter: cancelAfter}
			var metrics bridgeMetrics
			if err := streamH264(ctx, input, track, &metrics, &videoRecovery{}, &sourceTimeline{}, func(stdoutMessage) {}); err != nil {
				t.Fatal(err)
			}
			if track.writes != cancelAfter || metrics.videoFrames.Load() != completed {
				t.Fatalf("wrote %d packets and completed %d frames during cancellation", track.writes, metrics.videoFrames.Load())
			}
		})
	}
}
