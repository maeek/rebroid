package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pion/rtp"
	"github.com/pion/webrtc/v4"
)

// Run WEBRTC_BENCH_PEERS=4,8,16 go test -run '^TestWebRTCCapacity$' -v -count=1.
// Independent sources feed Unix media sockets at ~16 Mbps and 50 Opus packets/s.
// A peer holds 60 fps if every measured frame arrives complete within 50 ms of its
// source deadline. WEBRTC_BENCH_SECONDS controls measurement after a two-second warmup.
const (
	capacityWarmup     = 120
	capacityDeltaBytes = 30 * 1024
	capacityIDRBytes   = 128 * 1024
)

type capacityPeer struct {
	gopOffset int
	ready     chan struct{}
	fixture   *attemptFixture
	start     time.Time
	mu        sync.Mutex
	arrival   []time.Time
}

func capacityDeadline(start time.Time, frame int) time.Time {
	return start.Add(time.Duration(frame) * time.Second / 60)
}

// A 128 KiB fixture NAL fits in 111 FU-A fragments at the bridge MTU.
// Keep a bitmap per timestamp so retransmission and reordering can complete a
// frame until its deadline. Duplicate datagrams never increase the byte count.
type capacityFrame struct {
	seen               [2]uint64
	first, last        uint16
	start, end, config bool
	count, bytes       int
}

func (f *capacityFrame) accept(pkt *rtp.Packet, expected int, key bool) bool {
	switch pkt.Payload[0] & 31 {
	case 24:
		f.config = true
	case 28:
		slot := pkt.SequenceNumber % 128
		word, bit := &f.seen[slot/64], uint64(1)<<(slot%64)
		if *word&bit != 0 {
			return false
		}
		*word |= bit
		f.count++
		f.bytes += len(pkt.Payload) - 2
		if pkt.Payload[1]&0x80 != 0 {
			f.first, f.start = pkt.SequenceNumber, true
		}
		if pkt.Payload[1]&0x40 != 0 && pkt.Marker {
			f.last, f.end = pkt.SequenceNumber, true
		}
	default:
		return false
	}
	return f.start && f.end && (!key || f.config) && f.bytes+1 == expected && int(f.last-f.first)+1 == f.count
}

func (p *capacityPeer) receive(track *webrtc.TrackRemote) {
	<-p.ready
	var raw [1600]byte
	var pkt rtp.Packet
	video := track.Kind() == webrtc.RTPCodecTypeVideo
	var frames []capacityFrame
	if video {
		frames = make([]capacityFrame, len(p.arrival))
	}
	for {
		n, _, err := track.Read(raw[:])
		if err != nil {
			return
		}
		if !video || pkt.Unmarshal(raw[:n]) != nil || len(pkt.Payload) < 2 {
			continue
		}
		i := int((pkt.Timestamp-mediaRTPOrigin+750)/1500) - capacityWarmup
		if i < 0 || i >= len(frames) {
			continue
		}
		key := (i+capacityWarmup+p.gopOffset)%60 == 0
		expected := capacityDeltaBytes
		if key {
			expected = capacityIDRBytes
		}
		if frames[i].accept(&pkt, expected, key) {
			at := time.Now()
			p.mu.Lock()
			if p.arrival[i].IsZero() {
				p.arrival[i] = at
			}
			p.mu.Unlock()
		}
	}
}

func (p *capacityPeer) send() error {
	config := []byte{0, 0, 1, 0x67, 0x42, 0xe0, 0x1f, 0, 0, 1, 0x68, 0xce, 6, 0xe2}
	if _, err := p.fixture.video.Write(encodedMediaFrame(mediaKindVideo, 0, 0, mediaFlagConfig, config)); err != nil {
		return err
	}
	makeFrame := func(size int, nal byte, flags uint16) []byte {
		data := bytes.Repeat([]byte{0x55}, size)
		data[0] = nal
		return encodedMediaFrame(mediaKindVideo, 0, 0, flags, append([]byte{0, 0, 0, 1}, data...))
	}
	idr, delta := makeFrame(capacityIDRBytes, 0x65, mediaFlagKey), makeFrame(capacityDeltaBytes, 0x41, 0)
	audio := encodedMediaFrame(mediaKindAudio, 0, 0, 0, []byte{0xf8, 0xff, 0xfe})
	var audioIndex int
	for i := 0; i < capacityWarmup+len(p.arrival); i++ {
		time.Sleep(time.Until(capacityDeadline(p.start, i)))
		frame := delta
		if i == 0 || (i+p.gopOffset)%60 == 0 {
			frame = idr
		}
		binary.BigEndian.PutUint32(frame[8:], uint32(i+1))
		binary.BigEndian.PutUint64(frame[12:], uint64(i)*1_000_000/60)
		if _, err := p.fixture.video.Write(frame); err != nil {
			return err
		}
		if i%6 != 5 {
			binary.BigEndian.PutUint32(audio[8:], uint32(audioIndex))
			binary.BigEndian.PutUint64(audio[12:], uint64(audioIndex)*20_000)
			if _, err := p.fixture.audio.Write(audio); err != nil {
				return err
			}
			audioIndex++
		}
	}
	return nil
}

func benchmarkMediaSocket(t *testing.T) func() (io.ReadCloser, io.WriteCloser) {
	t.Helper()
	dir, err := os.MkdirTemp("", "rtc-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	path := filepath.Join(dir, "media.sock")
	listener, err := net.Listen("unix", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	return func() (io.ReadCloser, io.WriteCloser) {
		writer, err := net.Dial("unix", path)
		if err != nil {
			t.Fatal(err)
		}
		reader, err := listener.Accept()
		if err != nil {
			_ = writer.Close()
			t.Fatal(err)
		}
		return reader, writer
	}
}

func TestWebRTCCapacity(t *testing.T) {
	sizes := os.Getenv("WEBRTC_BENCH_PEERS")
	if sizes == "" {
		t.Skip("opt-in WebRTC receiver capacity benchmark")
	}
	seconds := 10
	if value := os.Getenv("WEBRTC_BENCH_SECONDS"); value != "" {
		n, err := strconv.Atoi(value)
		if err != nil || n < 1 || n > 600 {
			t.Fatalf("invalid benchmark duration %q", value)
		}
		seconds = n
	}
	frames := seconds * 60
	for _, size := range strings.Split(sizes, ",") {
		count, err := strconv.Atoi(size)
		if err != nil || count < 1 {
			t.Fatalf("invalid peer count %q", size)
		}
		t.Run(fmt.Sprint(count), func(t *testing.T) {
			conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
			if err != nil {
				t.Fatal(err)
			}
			var outbound net.PacketConn = conn
			switch profile := os.Getenv("WEBRTC_BENCH_LINK"); profile {
			case "", "loopback":
			case "remote":
				outbound = newCapacityLink(t, conn)
			default:
				conn.Close()
				t.Fatalf("unknown link profile %q", profile)
			}
			mux := webrtc.NewICEUDPMux(nil, outbound)
			t.Cleanup(func() { _ = mux.Close() })
			setting := loopbackICE()
			setting.SetICEUDPMux(mux)
			mediaSocket := benchmarkMediaSocket(t)
			peers := make([]*capacityPeer, count)
			for i := range peers {
				p := &capacityPeer{arrival: make([]time.Time, frames), ready: make(chan struct{}), gopOffset: i * 60 / count, fixture: startAttemptWithSetting(t, true, setting, mediaSocket)}
				peers[i] = p
				p.fixture.client.OnTrack(func(track *webrtc.TrackRemote, _ *webrtc.RTPReceiver) { p.receive(track) })
				p.fixture.connect(t)
				// Keep draining periodic bridge telemetry throughout setup and measurement.
				go func() {
					for {
						select {
						case <-p.fixture.events:
						case <-p.fixture.result:
							return
						}
					}
				}()
			}
			start := time.Now().Add(150 * time.Millisecond)
			errors := make(chan error, count)
			for i, p := range peers {
				p.start = start.Add(time.Duration(i) * time.Second / time.Duration(60*count))
				close(p.ready)
				go func() { errors <- p.send() }()
			}
			timeout := time.After(time.Duration(seconds+20) * time.Second)
			for range peers {
				select {
				case err := <-errors:
					if err != nil {
						t.Fatal(err)
					}
				case <-timeout:
					t.Fatal("media source stalled")
				}
			}
			time.Sleep(time.Until(capacityDeadline(start, frames+capacityWarmup).Add(100 * time.Millisecond)))
			passing, worst := 0, frames
			var keyLatencies []time.Duration
			var missingIDR, missingDelta, late int
			for _, p := range peers {
				p.mu.Lock()
				complete := 0
				for i, at := range p.arrival {
					key := (i+p.gopOffset)%60 == 0
					if key && !at.IsZero() {
						keyLatencies = append(keyLatencies, at.Sub(capacityDeadline(p.start, i+capacityWarmup)))
					}
					switch {
					case at.IsZero():
						if key {
							missingIDR++
						} else {
							missingDelta++
						}
					case at.After(capacityDeadline(p.start, i+capacityWarmup).Add(50 * time.Millisecond)):
						late++
					default:
						complete++
					}
				}
				p.mu.Unlock()
				worst = min(worst, complete)
				if complete == frames {
					passing++
				}
			}
			slices.Sort(keyLatencies)
			var keyP95 time.Duration
			if len(keyLatencies) > 0 {
				keyP95 = keyLatencies[(len(keyLatencies)*95-1)/100]
			}
			t.Logf("peers=%d holding60=%d worstOnTimeFPS=%.2f missingIDR=%d missingDelta=%d late=%d keyP95=%s", count, passing, float64(worst)*60/float64(frames), missingIDR, missingDelta, late, keyP95)
		})
	}
}

func TestCapacityFrameCountsLateFragmentsOnce(t *testing.T) {
	var frame capacityFrame
	packets := []rtp.Packet{
		{Header: rtp.Header{SequenceNumber: 0, Marker: true}, Payload: []byte{28, 0x45, 3}},
		{Header: rtp.Header{SequenceNumber: 65534}, Payload: []byte{28, 0x85, 1}},
		{Header: rtp.Header{SequenceNumber: 65534}, Payload: []byte{28, 0x85, 1}},
		{Header: rtp.Header{SequenceNumber: 65533}, Payload: []byte{24, 0}},
		{Header: rtp.Header{SequenceNumber: 65535}, Payload: []byte{28, 0x05, 2}},
	}
	for i := range packets {
		if frame.accept(&packets[i], 4, true) != (i == len(packets)-1) {
			t.Fatalf("incorrect completion on packet %d", i)
		}
	}
}
