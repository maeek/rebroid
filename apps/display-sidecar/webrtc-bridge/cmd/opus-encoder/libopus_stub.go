//go:build !opus

package main

import "errors"

// Builds without the opus tag keep `go test ./...` free of cgo and libopus.
// The sidecar treats this encoder's failure like any other audio failure.
type libopusEncoder struct{}

func newOpusEncoder(int, int) (*libopusEncoder, error) {
	return nil, errors.New("opus-encoder was built without libopus (build with -tags opus)")
}

func (*libopusEncoder) Encode([]byte, []byte) (int, error) { return 0, errors.New("no libopus") }
func (*libopusEncoder) Lookahead() int                     { return 0 }
func (*libopusEncoder) Close()                             {}
