package main

import (
	"fmt"
	"sort"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pion/rtcp"
	"github.com/pion/rtp"
	"github.com/pion/webrtc/v4"
)

type bridgeMetrics struct {
	videoInputFrames     atomic.Uint64
	videoFrames          atomic.Uint64
	videoDropped         atomic.Uint64
	audioFrames          atomic.Uint64
	rtpPackets           atomic.Uint64
	rtpBytes             atomic.Uint64
	rtpSendErrors        atomic.Uint64
	nacks                atomic.Uint64
	plis                 atomic.Uint64
	idlePlisIgnored      atomic.Uint64
	videoFeedback        receiverFeedback
	audioFeedback        receiverFeedback
	packetizationLatency latencySamples
	rtpWriteLatency      latencySamples
}

type latencySamples struct {
	mu     sync.Mutex
	values []float64
}

func (samples *latencySamples) observe(duration time.Duration) {
	samples.mu.Lock()
	samples.values = append(samples.values, float64(duration.Microseconds())/1000)
	if len(samples.values) > 600 {
		samples.values = samples.values[len(samples.values)-600:]
	}
	samples.mu.Unlock()
}

func (samples *latencySamples) takeP95() float64 {
	samples.mu.Lock()
	values := append([]float64(nil), samples.values...)
	samples.values = samples.values[:0]
	samples.mu.Unlock()
	if len(values) == 0 {
		return 0
	}
	sort.Float64s(values)
	index := (len(values)*95 + 99) / 100
	return values[index-1]
}

type receiverFeedback struct {
	packetsLost atomic.Uint64
	jitter      atomic.Uint64
}

type rtpWriter interface {
	WriteRTP(*rtp.Packet) error
}

// A track has one media worker. Pion copies the header inside WriteRTP, so
// consecutive fragments can reuse this packet while keeping independent payloads.
func (metrics *bridgeMetrics) rtpSender(track rtpWriter, payloadType uint8, ssrc uint32) func(uint32, bool, []byte) error {
	packet := rtp.Packet{Header: rtp.Header{
		Version: 2, PayloadType: payloadType, SSRC: ssrc,
		SequenceNumber: rtp.NewRandomSequencer().NextSequenceNumber(),
	}}
	return func(timestamp uint32, marker bool, payload []byte) error {
		packet.Timestamp, packet.Marker, packet.Payload = timestamp, marker, payload
		err := track.WriteRTP(&packet)
		packet.Payload = nil
		if err != nil {
			metrics.rtpSendErrors.Add(1)
			return err
		}
		packet.SequenceNumber++
		metrics.rtpPackets.Add(1)
		metrics.rtpBytes.Add(uint64(len(payload)))
		return nil
	}
}

func drainRTCP(sender *webrtc.RTPSender, metrics *bridgeMetrics, feedback *receiverFeedback, recovery *videoRecovery, emit func(stdoutMessage)) {
	encodings := sender.GetParameters().Encodings
	var ssrc uint32
	if len(encodings) > 0 {
		ssrc = uint32(encodings[0].SSRC)
	}
	for {
		packets, _, err := sender.ReadRTCP()
		if err != nil {
			return
		}
		for _, packet := range packets {
			handleRTCPPacket(packet, ssrc, metrics, feedback, recovery, emit)
		}
	}
}

func handleRTCPPacket(packet rtcp.Packet, ssrc uint32, metrics *bridgeMetrics, feedback *receiverFeedback, recovery *videoRecovery, emit func(stdoutMessage)) {
	switch value := packet.(type) {
	case *rtcp.TransportLayerNack:
		if value.MediaSSRC != ssrc {
			return
		}
		var requested uint64
		for _, pair := range value.Nacks {
			requested += uint64(len(pair.PacketList()))
		}
		metrics.nacks.Add(requested)
	case *rtcp.PictureLossIndication:
		if value.MediaSSRC != ssrc {
			return
		}
		metrics.plis.Add(1)
		if recovery != nil {
			decision := recovery.requestPLI(time.Now())
			if decision.idle() {
				metrics.idlePlisIgnored.Add(1)
			}
			if decision.requested {
				emit(stdoutMessage{Type: "video-resync-request", Message: "pli"})
			}
			if decision.trace {
				emit(stdoutMessage{
					Type: "log", replaceKey: "picture-loss-decision",
					Message: fmt.Sprintf("event=webrtc_picture_loss evidence=%s resetRequested=%t frameAgeMs=%d ackAgeMs=%d ackReceived=%d ackMatched=%d plis=%d nacks=%d packetsLost=%d",
						decision.evidence, decision.requested, decision.frameAge.Milliseconds(), decision.ackAge.Milliseconds(),
						decision.ackReceived, decision.ackMatched, metrics.plis.Load(), metrics.nacks.Load(), feedback.packetsLost.Load()),
				})
			}
		}
	case *rtcp.FullIntraRequest:
		for _, entry := range value.FIR {
			if entry.SSRC == ssrc {
				if recovery != nil && recovery.request(time.Now()) {
					emit(stdoutMessage{Type: "video-resync-request", Message: "fir"})
				}
				break
			}
		}
	case *rtcp.ReceiverReport:
		for _, report := range value.Reports {
			if report.SSRC != ssrc {
				continue
			}
			feedback.packetsLost.Store(uint64(report.TotalLost))
			feedback.jitter.Store(uint64(report.Jitter))
		}
	}
}

func metricSnapshot(metrics *bridgeMetrics, peerStats webrtc.StatsReport) map[string]float64 {
	snapshot := map[string]float64{
		"videoInputFrames":   float64(metrics.videoInputFrames.Load()),
		"videoFrames":        float64(metrics.videoFrames.Load()),
		"videoDropped":       float64(metrics.videoDropped.Load()),
		"audioFrames":        float64(metrics.audioFrames.Load()),
		"rtpPackets":         float64(metrics.rtpPackets.Load()),
		"rtpBytes":           float64(metrics.rtpBytes.Load()),
		"rtpSendErrors":      float64(metrics.rtpSendErrors.Load()),
		"nacks":              float64(metrics.nacks.Load()),
		"plis":               float64(metrics.plis.Load()),
		"idlePlisIgnored":    float64(metrics.idlePlisIgnored.Load()),
		"packetsLost":        float64(metrics.videoFeedback.packetsLost.Load()),
		"jitterRtp":          float64(metrics.videoFeedback.jitter.Load()),
		"packetizationP95Ms": metrics.packetizationLatency.takeP95(),
		"rtpWriteP95Ms":      metrics.rtpWriteLatency.takeP95(),
	}
	for _, entry := range peerStats {
		switch stat := entry.(type) {
		case webrtc.OutboundRTPStreamStats:
			if stat.Kind != "video" {
				continue
			}
			snapshot["retransmittedPackets"] = float64(stat.RetransmittedPacketsSent)
			snapshot["retransmittedBytes"] = float64(stat.RetransmittedBytesSent)
			snapshot["packetsDiscardedOnSend"] = float64(stat.PacketsDiscardedOnSend)
			snapshot["packetsSent"] = float64(stat.PacketsSent)
			snapshot["rtpSendDelayTotalMs"] = stat.TotalPacketSendDelay * 1_000
		case webrtc.RemoteInboundRTPStreamStats:
			if stat.Kind != "video" {
				continue
			}
			if stat.PacketsLost >= 0 {
				snapshot["packetsLost"] = float64(stat.PacketsLost)
			}
			snapshot["jitterMs"] = stat.Jitter * 1_000
			snapshot["roundTripTimeMs"] = stat.RoundTripTime * 1_000
		}
	}
	return snapshot
}

func reportBridgeMetrics(metrics *bridgeMetrics, peer *webrtc.PeerConnection, stop <-chan struct{}, emit func(stdoutMessage)) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	previous := map[string]float64{}
	previousAt := time.Now()
	for {
		select {
		case <-ticker.C:
			now := time.Now()
			snapshot := metricSnapshot(metrics, peer.GetStats())
			elapsed := now.Sub(previousAt).Seconds()
			if elapsed <= 0 {
				elapsed = 1
			}
			snapshot["bridgeInputFps"] = (snapshot["videoInputFrames"] - previous["videoInputFrames"]) / elapsed
			snapshot["rtpSentFps"] = (snapshot["videoFrames"] - previous["videoFrames"]) / elapsed
			packetDelta := snapshot["packetsSent"] - previous["packetsSent"]
			if packetDelta > 0 {
				snapshot["rtpSendDelayMs"] =
					(snapshot["rtpSendDelayTotalMs"] - previous["rtpSendDelayTotalMs"]) / packetDelta
			}
			emit(stdoutMessage{
				Type:    "metrics",
				Metrics: snapshot,
			})
			previous = snapshot
			previousAt = now
		case <-stop:
			return
		}
	}
}
