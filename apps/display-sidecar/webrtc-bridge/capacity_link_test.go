package main

import (
	"bytes"
	"net"
	"sync"
	"testing"
	"time"
)

// Model the sender's outbound bottleneck before packets enter the loopback socket.
// The return path is local. The buffer budget excludes packets already in flight.
type capacityLink struct {
	net.PacketConn
	mu      sync.Mutex
	tail    time.Time
	dropped int
	packets chan capacityDatagram
	done    chan struct{}
}

type capacityDatagram struct {
	data    []byte
	addr    net.Addr
	arrival time.Time
}

func newCapacityLink(t *testing.T, conn net.PacketConn) *capacityLink {
	link := &capacityLink{PacketConn: conn, packets: make(chan capacityDatagram, 2048), done: make(chan struct{})}
	var worker sync.WaitGroup
	worker.Go(func() {
		for {
			select {
			case <-link.done:
				return
			case packet := <-link.packets:
				time.Sleep(time.Until(packet.arrival))
				_, _ = conn.WriteTo(packet.data, packet.addr)
			}
		}
	})
	t.Cleanup(func() {
		close(link.done)
		worker.Wait()
		link.mu.Lock()
		defer link.mu.Unlock()
		t.Logf("simulated outbound queue drops=%d", link.dropped)
	})
	return link
}

func (l *capacityLink) WriteTo(p []byte, addr net.Addr) (int, error) {
	const bytesPerSecond = 32_000_000 / 8
	const queueDelay = 96 * 1024 * time.Second / bytesPerSecond
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	start := l.tail
	if now.After(start) {
		start = now
	}
	end := start.Add(time.Duration(len(p)) * time.Second / bytesPerSecond)
	if end.Sub(now) > queueDelay {
		l.dropped++
		return len(p), nil
	}
	l.tail = end
	l.packets <- capacityDatagram{bytes.Clone(p), addr, end.Add(15 * time.Millisecond)}
	return len(p), nil
}
