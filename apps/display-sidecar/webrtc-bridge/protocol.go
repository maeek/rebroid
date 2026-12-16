package main

import (
	"bufio"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"

	"github.com/pion/webrtc/v4"
)

type configMessage struct {
	Type         string   `json:"type"`
	SDP          string   `json:"sdp"`
	ICEAddresses []string `json:"iceAddresses"`
	STUNUrls     []string `json:"stunUrls"`
	MaxFPS       int      `json:"maxFps"`
	Audio        bool     `json:"audio"`
	H264FmtpLine string   `json:"h264FmtpLine"`
	H264Profile  string   `json:"h264ProfileLevelId"`
}

type stdinMessage struct {
	Type    string          `json:"type"`
	Payload json.RawMessage `json:"payload"`
}

type stdoutMessage struct {
	Type       string             `json:"type"`
	SDP        string             `json:"sdp,omitempty"`
	State      string             `json:"state,omitempty"`
	Message    string             `json:"message,omitempty"`
	Payload    json.RawMessage    `json:"payload,omitempty"`
	Metrics    map[string]float64 `json:"metrics,omitempty"`
	replaceKey string
	discardKey string
}

const (
	mediaHeaderBytes = 24
	mediaVersion     = 1
	mediaKindVideo   = 1
	mediaKindAudio   = 2
	mediaFlagConfig  = 1 << 0
	mediaFlagKey     = 1 << 1
	mediaFlagGap     = 1 << 2
	maxMediaBytes    = 16 * 1024 * 1024
)

var mediaMagic = [4]byte{'R', 'B', 'D', '1'}

type mediaFrame struct {
	kind          uint8
	sequence      uint32
	timestampUs   uint64
	config        bool
	keyFrame      bool
	discontinuity bool
	data          []byte
}

func readMediaFrame(reader io.Reader, expectedKind uint8) (mediaFrame, error) {
	header := make([]byte, mediaHeaderBytes)
	if _, err := io.ReadFull(reader, header); err != nil {
		return mediaFrame{}, err
	}
	return readMediaPayload(reader, expectedKind, header, nil)
}

func readMediaPayload(reader io.Reader, expectedKind uint8, header []byte, scratch *[]byte) (mediaFrame, error) {
	if string(header[:4]) != string(mediaMagic[:]) || header[4] != mediaVersion {
		return mediaFrame{}, errors.New("invalid RBD1 media header")
	}
	kind := header[5]
	if kind != expectedKind {
		return mediaFrame{}, errors.New("unexpected RBD1 media kind")
	}
	flags := binary.BigEndian.Uint16(header[6:8])
	size := binary.BigEndian.Uint32(header[20:24])
	if size == 0 || size > maxMediaBytes {
		return mediaFrame{}, errors.New("invalid RBD1 media payload length")
	}
	var data []byte
	reusable := scratch != nil && flags&(mediaFlagConfig|mediaFlagKey) == 0 && size <= maxVideoScratchBytes
	if reusable {
		if cap(*scratch) < int(size) {
			capacity := min(maxVideoScratchBytes, max(int(size), 2*cap(*scratch)))
			*scratch = make([]byte, capacity)
		}
		data = (*scratch)[:size]
	} else {
		data = make([]byte, size)
	}
	if _, err := io.ReadFull(reader, data); err != nil {
		return mediaFrame{}, err
	}
	if reusable && hasH264ParameterSets(data) {
		// Pion may retain an in-band SPS/PPS across access units.
		data = append([]byte(nil), data...)
	}
	return mediaFrame{
		kind:          kind,
		sequence:      binary.BigEndian.Uint32(header[8:12]),
		timestampUs:   binary.BigEndian.Uint64(header[12:20]),
		config:        flags&mediaFlagConfig != 0,
		keyFrame:      flags&mediaFlagKey != 0,
		discontinuity: flags&mediaFlagGap != 0,
		data:          data,
	}, nil
}

func readCommands(reader *bufio.Scanner, send func([]byte) error) error {
	for reader.Scan() {
		var message stdinMessage
		if json.Unmarshal(reader.Bytes(), &message) != nil {
			continue
		}
		if message.Type == "datachannel" && len(message.Payload) > 0 {
			if err := send(message.Payload); err != nil {
				return err
			}
		}
	}
	return reader.Err()
}

func pointerEvent(payload []byte) (phase string, movementKey string) {
	var message struct {
		Type      string
		Action    string
		EventType string
		PointerID uint32
	}
	if json.Unmarshal(payload, &message) != nil || message.Type != "touch" || message.Action != "pointer" {
		return "", ""
	}
	// The browser alternates between two slots, with unique IDs for each contact.
	if message.PointerID%2 == 1 {
		return message.EventType, "pointer-move-secondary"
	}
	return message.EventType, "pointer-move"
}

func iceServers(urls []string) []webrtc.ICEServer {
	if len(urls) == 0 {
		return nil
	}
	return []webrtc.ICEServer{{URLs: urls}}
}
