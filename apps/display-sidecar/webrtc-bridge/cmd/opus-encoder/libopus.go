//go:build opus

package main

/*
// Development builds find libopus through pkg-config. The image build adds the
// opus_static tag to link Debian's libopus.a directly, so the binary needs only
// the C library already in the runtime image. Go rejects -l:libopus.a in cgo
// directives, so -Bstatic selects the archive for -lopus alone.
#cgo !opus_static pkg-config: opus
#cgo opus_static CFLAGS: -I/usr/include/opus
#cgo opus_static LDFLAGS: -Wl,-Bstatic -lopus -Wl,-Bdynamic -lm
#include <opus.h>

// opus_encoder_ctl is variadic, which cgo cannot call directly.
static int rebroid_opus_set_int(OpusEncoder *encoder, int request, opus_int32 value) {
  switch (request) {
  case OPUS_SET_BITRATE_REQUEST:
    return opus_encoder_ctl(encoder, OPUS_SET_BITRATE(value));
  case OPUS_SET_COMPLEXITY_REQUEST:
    return opus_encoder_ctl(encoder, OPUS_SET_COMPLEXITY(value));
  case OPUS_SET_SIGNAL_REQUEST:
    return opus_encoder_ctl(encoder, OPUS_SET_SIGNAL(value));
  }
  return OPUS_UNIMPLEMENTED;
}

static int rebroid_opus_lookahead(OpusEncoder *encoder, opus_int32 *value) {
  return opus_encoder_ctl(encoder, OPUS_GET_LOOKAHEAD(value));
}
*/
import "C"

import (
	"errors"
	"fmt"
	"unsafe"
)

type libopusEncoder struct {
	encoder   *C.OpusEncoder
	lookahead int
}

// Restricted low delay keeps the encoder in CELT: no speech/music mode
// switching, the shortest lookahead, and the same CPU cost as the default
// application for music.
func newOpusEncoder(bitrate, complexity int) (*libopusEncoder, error) {
	var status C.int
	encoder := C.opus_encoder_create(sampleRate, channels, C.OPUS_APPLICATION_RESTRICTED_LOWDELAY, &status)
	if status != C.OPUS_OK || encoder == nil {
		return nil, opusError("create encoder", status)
	}
	result := &libopusEncoder{encoder: encoder}
	settings := []struct {
		request C.int
		value   int
		name    string
	}{
		{C.OPUS_SET_BITRATE_REQUEST, bitrate, "set bitrate"},
		{C.OPUS_SET_COMPLEXITY_REQUEST, complexity, "set complexity"},
		{C.OPUS_SET_SIGNAL_REQUEST, int(C.OPUS_SIGNAL_MUSIC), "set signal"},
	}
	for _, setting := range settings {
		if status := C.rebroid_opus_set_int(encoder, setting.request, C.opus_int32(setting.value)); status != C.OPUS_OK {
			result.Close()
			return nil, opusError(setting.name, status)
		}
	}
	var lookahead C.opus_int32
	if status := C.rebroid_opus_lookahead(encoder, &lookahead); status != C.OPUS_OK {
		result.Close()
		return nil, opusError("read lookahead", status)
	}
	result.lookahead = int(lookahead)
	return result, nil
}

func (encoder *libopusEncoder) Encode(pcm []byte, out []byte) (int, error) {
	if len(pcm) != frameBytes || len(out) == 0 {
		return 0, errors.New("invalid Opus frame buffers")
	}
	// PCM is interleaved s16le; every supported target (amd64, arm64) is
	// little-endian, so the bytes are already opus_int16 values.
	size := C.opus_encode(
		encoder.encoder,
		(*C.opus_int16)(unsafe.Pointer(&pcm[0])),
		frameSamples,
		(*C.uchar)(unsafe.Pointer(&out[0])),
		C.opus_int32(len(out)),
	)
	if size < 0 {
		return 0, opusError("encode", size)
	}
	return int(size), nil
}

func (encoder *libopusEncoder) Lookahead() int { return encoder.lookahead }

func (encoder *libopusEncoder) Close() {
	if encoder.encoder != nil {
		C.opus_encoder_destroy(encoder.encoder)
		encoder.encoder = nil
	}
}

func opusError(action string, status C.int) error {
	return fmt.Errorf("libopus %s: %s", action, C.GoString(C.opus_strerror(status)))
}
