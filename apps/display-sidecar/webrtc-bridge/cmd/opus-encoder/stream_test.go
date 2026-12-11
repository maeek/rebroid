package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"strings"
	"testing"
)

type recordingEncoder struct {
	frames [][]byte
}

func (encoder *recordingEncoder) Encode(pcm []byte, out []byte) (int, error) {
	encoder.frames = append(encoder.frames, append([]byte(nil), pcm...))
	// The fake packet is the frame index, so tests can match output to input.
	out[0] = byte(len(encoder.frames))
	return 1, nil
}

func (*recordingEncoder) Lookahead() int { return 120 }

type outputPacket struct {
	ptsAndFlags uint64
	data        []byte
}

func rawStream(packets ...[]byte) *bytes.Buffer {
	var stream bytes.Buffer
	binary.Write(&stream, binary.BigEndian, uint32(codecRaw))
	for _, packet := range packets {
		stream.Write(packet)
	}
	return &stream
}

func rawPacket(ptsAndFlags uint64, pcm []byte) []byte {
	packet := make([]byte, packetHeaderBytes+len(pcm))
	binary.BigEndian.PutUint64(packet, ptsAndFlags)
	binary.BigEndian.PutUint32(packet[8:], uint32(len(pcm)))
	copy(packet[packetHeaderBytes:], pcm)
	return packet
}

// tone returns samples stereo frames whose every byte is fill.
func tone(samples int, fill byte) []byte {
	return bytes.Repeat([]byte{fill}, samples*bytesPerSample)
}

func parseOutput(t *testing.T, output []byte) (uint32, []outputPacket) {
	t.Helper()
	if len(output) < 4 {
		t.Fatalf("output has no codec header: %x", output)
	}
	codec := binary.BigEndian.Uint32(output)
	var packets []outputPacket
	for rest := output[4:]; len(rest) > 0; {
		if len(rest) < packetHeaderBytes {
			t.Fatalf("truncated packet header: %x", rest)
		}
		size := binary.BigEndian.Uint32(rest[8:])
		packets = append(packets, outputPacket{
			ptsAndFlags: binary.BigEndian.Uint64(rest),
			data:        rest[packetHeaderBytes : packetHeaderBytes+int(size)],
		})
		rest = rest[packetHeaderBytes+int(size):]
	}
	return codec, packets
}

func TestTranscodeRebuffersRawPacketsIntoTimestampedFrames(t *testing.T) {
	// scrcpy reads PCM in device-sized chunks; 15 ms + 15 ms + 10 ms is two frames.
	input := rawStream(
		rawPacket(flagConfig, []byte{0}),
		rawPacket(1_000_000, tone(720, 1)),
		rawPacket(1_015_000, tone(720, 2)),
		rawPacket(1_030_000, tone(480, 3)),
	)
	var output bytes.Buffer
	encoder := &recordingEncoder{}

	stats, err := transcode(input, &output, encoder)
	if err != nil {
		t.Fatal(err)
	}

	codec, packets := parseOutput(t, output.Bytes())
	if codec != codecOpus {
		t.Fatalf("codec = %x, want opus", codec)
	}
	if len(packets) != 3 || packets[0].ptsAndFlags != flagConfig {
		t.Fatalf("packets = %+v, want OpusHead config then two frames", packets)
	}
	head := packets[0].data
	if string(head[:8]) != "OpusHead" || head[9] != 2 ||
		binary.LittleEndian.Uint16(head[10:]) != 120 || binary.LittleEndian.Uint32(head[12:]) != 48_000 {
		t.Fatalf("OpusHead = %x", head)
	}
	if packets[1].ptsAndFlags != 1_000_000 || packets[2].ptsAndFlags != 1_020_000 {
		t.Fatalf("frame timestamps = %d, %d; want 1000000, 1020000", packets[1].ptsAndFlags, packets[2].ptsAndFlags)
	}
	second := encoder.frames[1]
	if second[0] != 2 || second[(480*bytesPerSample)-1] != 2 || second[480*bytesPerSample] != 3 {
		t.Fatal("second frame does not join the end of packet two with packet three")
	}
	if stats.encodedFrames != 2 || stats.silentFrames != 0 {
		t.Fatalf("stats = %+v", stats)
	}
}

func TestTranscodeSkipsSilenceAfterItsFirstFrame(t *testing.T) {
	input := rawStream(
		rawPacket(0, tone(frameSamples, 9)),
		rawPacket(20_000, tone(frameSamples, 0)),
		rawPacket(40_000, tone(frameSamples, 0)),
		rawPacket(60_000, tone(frameSamples, 0)),
		rawPacket(80_000, tone(frameSamples, 7)),
	)
	var output bytes.Buffer
	encoder := &recordingEncoder{}

	stats, err := transcode(input, &output, encoder)
	if err != nil {
		t.Fatal(err)
	}

	_, packets := parseOutput(t, output.Bytes())
	var timestamps []uint64
	for _, packet := range packets[1:] {
		timestamps = append(timestamps, packet.ptsAndFlags)
	}
	want := []uint64{0, 20_000, 80_000}
	if len(timestamps) != len(want) {
		t.Fatalf("timestamps = %v, want %v", timestamps, want)
	}
	for index := range want {
		if timestamps[index] != want[index] {
			t.Fatalf("timestamps = %v, want %v", timestamps, want)
		}
	}
	if stats.encodedFrames != 3 || stats.silentFrames != 2 {
		t.Fatalf("stats = %+v", stats)
	}
}

// countingPCM returns samples stereo frames whose left channel counts up from
// first, so a test can tell whether any sample was dropped or repeated.
func countingPCM(first, samples int) []byte {
	pcm := make([]byte, samples*bytesPerSample)
	for index := 0; index < samples; index++ {
		binary.LittleEndian.PutUint16(pcm[index*bytesPerSample:], uint16(first+index))
	}
	return pcm
}

func TestTranscodeKeepsAContinuousTimelineThroughCaptureTimestampJitter(t *testing.T) {
	// scrcpy stamps each AudioRecord read with AudioRecord.getTimestamp(), which
	// describes some recent frame rather than the read's first sample. The stamps
	// wander tens of milliseconds around the true sample clock, and scrcpy only
	// keeps them increasing.
	jitterUs := []int64{0, 18_000, -22_000, 35_000, 4_000, -30_000, 27_000, -9_000}
	const readSamples = 1024
	const reads = 120
	var packets [][]byte
	var previous uint64
	for read := 0; read < reads; read++ {
		trueUs := int64(5_000_000) + int64(read*readSamples)*1_000_000/sampleRate
		pts := uint64(trueUs + jitterUs[read%len(jitterUs)])
		if read > 0 && pts <= previous {
			pts = previous + 1
		}
		previous = pts
		packets = append(packets, rawPacket(pts, countingPCM(read*readSamples, readSamples)))
	}
	var output bytes.Buffer
	encoder := &recordingEncoder{}

	if _, err := transcode(rawStream(packets...), &output, encoder); err != nil {
		t.Fatal(err)
	}

	wantFrames := reads * readSamples / frameSamples
	if len(encoder.frames) != wantFrames {
		t.Fatalf("encoded %d frames, want %d: jitter dropped audio", len(encoder.frames), wantFrames)
	}
	for frameIndex, frame := range encoder.frames {
		for sample := 0; sample < frameSamples; sample++ {
			got := binary.LittleEndian.Uint16(frame[sample*bytesPerSample:])
			if want := uint16(frameIndex*frameSamples + sample); got != want {
				t.Fatalf("frame %d sample %d = %d, want %d", frameIndex, sample, got, want)
			}
		}
	}
	_, outputPackets := parseOutput(t, output.Bytes())
	for index, packet := range outputPackets[1:] {
		if want := uint64(5_000_000 + index*frameDurationUs); packet.ptsAndFlags != want {
			t.Fatalf("frame %d PTS = %d, want %d: frames must be exactly 20 ms apart", index, packet.ptsAndFlags, want)
		}
	}
}

func TestTranscodeCarriesACaptureGapToTheNextFrameWithoutDroppingSamples(t *testing.T) {
	input := rawStream(
		rawPacket(0, countingPCM(0, 480)),
		// Half a second later: the device delivered nothing in between.
		rawPacket(500_000, countingPCM(480, 2*frameSamples)),
	)
	var output bytes.Buffer
	encoder := &recordingEncoder{}

	stats, err := transcode(input, &output, encoder)
	if err != nil {
		t.Fatal(err)
	}

	_, packets := parseOutput(t, output.Bytes())
	var timestamps []uint64
	for _, packet := range packets[1:] {
		timestamps = append(timestamps, packet.ptsAndFlags)
	}
	// Frame 0 holds the 10 ms before the gap and the first 10 ms after it;
	// frame 1 starts 10 ms into the new packet.
	if len(timestamps) != 2 || timestamps[0] != 0 || timestamps[1] != 510_000 {
		t.Fatalf("timestamps = %v, want [0 510000]", timestamps)
	}
	for frameIndex, frame := range encoder.frames {
		first := binary.LittleEndian.Uint16(frame)
		if want := uint16(frameIndex * frameSamples); first != want {
			t.Fatalf("frame %d starts at sample %d, want %d", frameIndex, first, want)
		}
	}
	if stats.timelineGaps != 1 {
		t.Fatalf("stats = %+v, want one timeline gap", stats)
	}
}

func TestTranscodePassesScrcpyAudioFailuresThrough(t *testing.T) {
	for _, codec := range []uint32{codecDisabled, codecError} {
		var output bytes.Buffer
		input := bytes.NewBuffer(binary.BigEndian.AppendUint32(nil, codec))

		if _, err := transcode(input, &output, &recordingEncoder{}); err != nil {
			t.Fatal(err)
		}
		if want := binary.BigEndian.AppendUint32(nil, codec); !bytes.Equal(output.Bytes(), want) {
			t.Fatalf("codec %d became %x", codec, output.Bytes())
		}
	}
}

func TestTranscodeRejectsMalformedRawStreams(t *testing.T) {
	cases := map[string]*bytes.Buffer{
		"opus input":     bytes.NewBuffer(binary.BigEndian.AppendUint32(nil, codecOpus)),
		"session packet": rawStream(rawPacket(flagSession, []byte{0})),
		"split sample":   rawStream(rawPacket(0, []byte{1, 2, 3})),
		"empty packet":   rawStream(rawPacket(0, nil)),
		"truncated":      rawStream(rawPacket(0, tone(10, 1))[:20]),
	}
	for name, input := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := transcode(input, &bytes.Buffer{}, &recordingEncoder{})
			if err == nil {
				t.Fatal("transcode accepted a malformed stream")
			}
		})
	}
}

type failingWriter struct{}

func (failingWriter) Write([]byte) (int, error) { return 0, errors.New("closed") }

func TestTranscodeStopsWhenTheSidecarStopsReading(t *testing.T) {
	input := rawStream(rawPacket(0, tone(frameSamples, 1)))
	_, err := transcode(input, failingWriter{}, &recordingEncoder{})
	if err == nil || !strings.Contains(err.Error(), "closed") {
		t.Fatalf("err = %v, want the write failure", err)
	}
}

func TestIsSilent(t *testing.T) {
	frame := make([]byte, frameBytes)
	if !isSilent(frame) {
		t.Fatal("zero frame is not silent")
	}
	frame[frameBytes-1] = 1
	if isSilent(frame) {
		t.Fatal("frame with a non-zero last byte is silent")
	}
}
