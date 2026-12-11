// Command opus-encoder reads scrcpy's raw PCM audio stream on stdin and writes
// the equivalent scrcpy Opus stream on stdout. The display sidecar runs one per
// display source whose device has no usable Opus encoder, such as ReDroid.
package main

import (
	"flag"
	"fmt"
	"os"
)

func main() {
	bitrate := flag.Int("bitrate", 128_000, "Opus bitrate in bits per second")
	complexity := flag.Int("complexity", 5, "Opus encoder complexity, 0 to 10")
	flag.Parse()
	if *bitrate < 6_000 || *bitrate > 510_000 || *complexity < 0 || *complexity > 10 {
		fmt.Fprintln(os.Stderr, "invalid Opus encoder settings")
		os.Exit(2)
	}

	encoder, err := newOpusEncoder(*bitrate, *complexity)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer encoder.Close()

	stats, err := transcode(os.Stdin, os.Stdout, encoder)
	if err != nil {
		fmt.Fprintf(os.Stderr, "opus encoder stopped after %d encoded and %d silent frames, %d capture gaps: %v\n",
			stats.encodedFrames, stats.silentFrames, stats.timelineGaps, err)
		os.Exit(1)
	}
}
