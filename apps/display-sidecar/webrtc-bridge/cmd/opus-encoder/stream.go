package main

import (
	"bufio"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
)

// scrcpy stream framing: a 4-byte codec ID, then packets with a 12-byte
// header (flags and PTS in 8 bytes, payload length in 4).
const (
	codecDisabled = 0
	codecError    = 1
	codecRaw      = 0x00726177 // "raw"
	codecOpus     = 0x6f707573 // "opus"

	packetHeaderBytes = 12
	flagSession       = uint64(1) << 63
	flagConfig        = uint64(1) << 62
	ptsMask           = uint64(1)<<61 - 1
	maxRawPacketBytes = 1 << 20

	sampleRate      = 48_000
	channels        = 2
	bytesPerSample  = 2 * channels // interleaved s16le stereo
	frameSamples    = 960          // 20 ms
	frameBytes      = frameSamples * bytesPerSample
	frameDurationUs = frameSamples * 1_000_000 / sampleRate
	// Capture timestamps wander tens of milliseconds around the sample clock.
	// Only a packet this far ahead of it marks audio the device never
	// delivered.
	minTimelineGapUs   = 200_000
	maxOpusPacketBytes = 4000
)

type frameEncoder interface {
	// Encode one 20 ms frame of interleaved s16le stereo PCM into out.
	Encode(pcm []byte, out []byte) (int, error)
	// Lookahead is the encoder delay in 48 kHz samples, for the OpusHead pre-skip.
	Lookahead() int
}

type transcodeStats struct {
	encodedFrames uint64
	silentFrames  uint64
	timelineGaps  uint64
}

// sampleClock times frames by counting samples from the first capture
// timestamp. scrcpy stamps each AudioRecord read with
// AudioRecord.getTimestamp(), which describes a recent frame rather than the
// read's first sample, so the stamps jitter by tens of milliseconds. Copying
// that jitter into frame timestamps makes the receiver's jitter buffer stretch
// and squeeze the audio, so frames stay exactly 20 ms apart instead. A real
// capture gap moves the clock forward at the next frame boundary, which keeps
// every sample and never moves the timeline backwards.
type sampleClock struct {
	started    bool
	baseUs     uint64
	samples    uint64
	pendingGap uint64
}

// observe accounts for a packet's capture timestamp before its samples are
// added, and reports whether it opened a gap.
func (clock *sampleClock) observe(pts uint64) bool {
	if !clock.started {
		clock.started = true
		clock.baseUs = pts
		return false
	}
	expected := clock.baseUs + clock.pendingGap + clock.timeOf(clock.samples)
	if pts < expected+minTimelineGapUs {
		return false
	}
	clock.pendingGap += pts - expected
	return true
}

// startFrame marks the next sample as a frame's first and returns its time.
func (clock *sampleClock) startFrame() uint64 {
	clock.baseUs += clock.pendingGap
	clock.pendingGap = 0
	return clock.baseUs + clock.timeOf(clock.samples)
}

func (clock *sampleClock) add(samples int) {
	clock.samples += uint64(samples)
}

func (*sampleClock) timeOf(samples uint64) uint64 {
	return samples * 1_000_000 / sampleRate
}

// transcode turns scrcpy's raw PCM audio stream into the scrcpy Opus stream
// the sidecar already relays.
//
// Remote submix delivers exact zeros while nothing plays, so digital silence
// is neither encoded nor sent after its first frame. That first silent frame
// is encoded to flush the encoder's lookahead, which leaves the encoder and
// every decoder in the same all-zero state; skipping later frames on both
// sides keeps them in step without a reset. Receivers see a timestamp gap.
func transcode(input io.Reader, output io.Writer, encoder frameEncoder) (transcodeStats, error) {
	var stats transcodeStats
	reader := bufio.NewReaderSize(input, 64*1024)
	writer := bufio.NewWriterSize(output, 8*1024)

	var codecHeader [4]byte
	if _, err := io.ReadFull(reader, codecHeader[:]); err != nil {
		if errors.Is(err, io.EOF) {
			return stats, nil
		}
		return stats, err
	}
	switch codec := binary.BigEndian.Uint32(codecHeader[:]); codec {
	case codecDisabled, codecError:
		// Pass scrcpy's own verdict through unchanged.
		if _, err := writer.Write(codecHeader[:]); err != nil {
			return stats, err
		}
		return stats, writer.Flush()
	case codecRaw:
	default:
		return stats, fmt.Errorf("unexpected scrcpy audio codec 0x%x", codec)
	}

	binary.BigEndian.PutUint32(codecHeader[:], codecOpus)
	if _, err := writer.Write(codecHeader[:]); err != nil {
		return stats, err
	}
	if err := writePacket(writer, flagConfig, opusHead(encoder.Lookahead())); err != nil {
		return stats, err
	}

	var header [packetHeaderBytes]byte
	frame := make([]byte, frameBytes)
	encoded := make([]byte, maxOpusPacketBytes)
	payload := make([]byte, 0, 16*1024)
	filled := 0
	var framePts uint64
	var clock sampleClock
	silentRun := 0

	emit := func() error {
		filled = 0
		if isSilent(frame) {
			silentRun++
			if silentRun > 1 {
				stats.silentFrames++
				return nil
			}
		} else {
			silentRun = 0
		}
		size, err := encoder.Encode(frame, encoded)
		if err != nil {
			return err
		}
		stats.encodedFrames++
		return writePacket(writer, framePts, encoded[:size])
	}

	for {
		if _, err := io.ReadFull(reader, header[:]); err != nil {
			if errors.Is(err, io.EOF) {
				return stats, nil
			}
			return stats, err
		}
		flags := binary.BigEndian.Uint64(header[:8])
		size := binary.BigEndian.Uint32(header[8:])
		if flags&flagSession != 0 {
			return stats, errors.New("unexpected scrcpy session packet in audio stream")
		}
		if size == 0 || size > maxRawPacketBytes {
			return stats, fmt.Errorf("invalid raw audio packet length %d", size)
		}
		if cap(payload) < int(size) {
			payload = make([]byte, size)
		}
		payload = payload[:size]
		if _, err := io.ReadFull(reader, payload); err != nil {
			return stats, err
		}
		if flags&flagConfig != 0 {
			continue
		}
		if size%bytesPerSample != 0 {
			return stats, fmt.Errorf("raw audio packet of %d bytes splits a sample", size)
		}
		if clock.observe(flags & ptsMask) {
			stats.timelineGaps++
		}
		for offset := 0; offset < len(payload); {
			if filled == 0 {
				framePts = clock.startFrame()
			}
			copied := copy(frame[filled:], payload[offset:])
			filled += copied
			offset += copied
			clock.add(copied / bytesPerSample)
			if filled == frameBytes {
				if err := emit(); err != nil {
					return stats, err
				}
			}
		}
		if err := writer.Flush(); err != nil {
			return stats, err
		}
	}
}

func writePacket(writer *bufio.Writer, ptsAndFlags uint64, data []byte) error {
	var header [packetHeaderBytes]byte
	binary.BigEndian.PutUint64(header[:8], ptsAndFlags)
	binary.BigEndian.PutUint32(header[8:], uint32(len(data)))
	if _, err := writer.Write(header[:]); err != nil {
		return err
	}
	_, err := writer.Write(data)
	return err
}

// opusHead is the RFC 7845 identification header, which scrcpy also sends as
// the Opus config packet.
func opusHead(preSkip int) []byte {
	head := make([]byte, 19)
	copy(head, "OpusHead")
	head[8] = 1
	head[9] = channels
	binary.LittleEndian.PutUint16(head[10:], uint16(preSkip))
	binary.LittleEndian.PutUint32(head[12:], sampleRate)
	return head
}

func isSilent(pcm []byte) bool {
	var acc uint64
	for offset := 0; offset+8 <= len(pcm); offset += 8 {
		acc |= binary.LittleEndian.Uint64(pcm[offset:])
	}
	return acc == 0
}
