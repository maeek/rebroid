package main

import (
	"bufio"
	"context"
	"io"
	"slices"
	"time"

	"github.com/pion/rtp/codecs"
)

const (
	videoClockRate         = uint64(90_000)
	videoRTPMTU            = uint16(1_200)
	keyFrameBurstPackets   = 16
	keyFramePacketInterval = 75 * time.Microsecond
	keyFramePacingWindow   = 8 * time.Millisecond
)

func streamH264(
	ctx context.Context,
	input io.Reader,
	track rtpWriter,
	metrics *bridgeMetrics,
	recovery *videoRecovery,
	timeline *sourceTimeline,
	emit func(stdoutMessage),
) error {
	sendRTP := metrics.rtpSender(track, 96, 1)
	var payloader codecs.H264Payloader
	video := videoInput{reader: bufio.NewReaderSize(input, 64*1024)}

	for ctx.Err() == nil {
		frame, reset, err := video.next()
		if err != nil {
			if err == io.EOF {
				return nil
			}
			return err
		}
		var rtpTimestamp uint32
		if !frame.config {
			metrics.videoInputFrames.Add(1)
			rtpTimestamp, err = timeline.rtpTimestamp(mediaKindVideo, frame.timestampUs, videoClockRate)
			if err != nil {
				return err
			}
		}
		unit, err := recovery.accept(frame, reset, time.Now())
		if err != nil {
			return err
		}
		if unit.data == nil {
			if !frame.config {
				metrics.videoDropped.Add(1)
			}
			continue
		}
		packetizationStarted := time.Now()
		payload := unit.data
		if len(unit.config) != 0 {
			payload = slices.Concat(unit.config, unit.data)
		}
		fragments := payloader.Payload(videoRTPMTU-12, payload) // Fixed RTP header is 12 bytes.
		metrics.packetizationLatency.observe(time.Since(packetizationStarted))
		if len(fragments) == 0 {
			metrics.videoDropped.Add(1)
			if err := recovery.rejectUnwrittenFrame(frame.timestampUs, time.Now()); err != nil {
				return err
			}
			continue
		}
		writeStarted := time.Now()
		recovery.beginFrame(rtpTimestamp, unit)
		for i, fragment := range fragments {
			// A back-to-back IDR can overflow the receiver's UDP buffer.
			// Count time spent writing toward each deadline, and cap pacing for a large IDR.
			if frame.keyFrame && i > 0 && i%keyFrameBurstPackets == 0 {
				offset := min(
					keyFramePacketInterval*time.Duration(i),
					keyFramePacingWindow*time.Duration(i)/time.Duration(len(fragments)),
				)
				time.Sleep(time.Until(writeStarted.Add(offset)))
				if ctx.Err() != nil {
					return nil
				}
			}
			if err := sendRTP(rtpTimestamp, i == len(fragments)-1, fragment); err != nil {
				return err
			}
		}
		metrics.rtpWriteLatency.observe(time.Since(writeStarted))
		recovery.finishFrame(unit, time.Now())
		if metrics.videoFrames.Add(1) == 1 {
			emit(stdoutMessage{Type: "log", Message: "first timestamped video access unit written"})
		}
	}
	return nil
}
