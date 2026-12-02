package main

import (
	"bufio"
	"context"
	"errors"
	"io"
)

const audioClockRate = uint64(48_000)

func streamOpus(
	ctx context.Context,
	input io.Reader,
	track rtpWriter,
	metrics *bridgeMetrics,
	timeline *sourceTimeline,
	emit func(stdoutMessage),
) error {
	sendRTP := metrics.rtpSender(track, 111, 2)
	reader := bufio.NewReader(input)

	for ctx.Err() == nil {
		frame, err := readMediaFrame(reader, mediaKindAudio)
		if err != nil {
			if errors.Is(err, io.EOF) {
				return nil
			}
			return err
		}
		if frame.config {
			continue
		}
		rtpTimestamp, err := timeline.rtpTimestamp(
			mediaKindAudio,
			frame.timestampUs,
			audioClockRate,
		)
		if err != nil {
			return err
		}
		if err := sendRTP(rtpTimestamp, true, frame.data); err != nil {
			return err
		}
		if metrics.audioFrames.Add(1) == 1 {
			emit(stdoutMessage{Type: "log", Message: "first timestamped audio packet written"})
		}
	}
	return nil
}
