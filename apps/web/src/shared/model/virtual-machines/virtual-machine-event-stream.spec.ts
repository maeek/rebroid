import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { ActionResultError } from '@/shared/actions/action-result'
import { startVirtualMachineStream, type VirtualMachineStreamStatus } from './virtual-machine-event-stream'
import type { VirtualMachineEventStream, VirtualMachineStreamEvent } from '@/shared/contracts/virtual-machines'

class FakeSocket {
  onmessage: ((message: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  closed = false
  constructor(readonly url: string) {}
  close() {
    this.closed = true
  }
  send(event: VirtualMachineStreamEvent) {
    this.onmessage?.({ data: JSON.stringify({ type: 'event', event }) })
  }
}

const failure = (code: 'unauthenticated' | 'forbidden' | 'not_found' | 'upstream_unavailable', status: number) =>
  new ActionResultError({ code, message: code, requestId: 'r', status })

const snapshot: VirtualMachineStreamEvent = { kind: 'snapshot', hosts: [], machines: [] }
const flush = () => vi.advanceTimersByTimeAsync(0)
const setVisibility = (state: 'hidden' | 'visible') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

/** Passes time the way a live socket does: the orchestrator sends a heartbeat every 15 seconds. */
const idle = async (ms: number) => {
  for (let elapsed = 0; elapsed < ms; elapsed += 15_000) {
    await vi.advanceTimersByTimeAsync(Math.min(15_000, ms - elapsed))
    sockets.at(-1)?.onmessage?.({ data: JSON.stringify({ type: 'heartbeat', at: 'now' }) })
  }
}

let sockets: FakeSocket[]
let statuses: VirtualMachineStreamStatus[]
let mint: Mock<(signal: AbortSignal) => Promise<VirtualMachineEventStream>>
let events: VirtualMachineStreamEvent[]
let onReconnected: Mock<() => void>
let stop: () => void

const start = () => {
  stop = startVirtualMachineStream({
    mint,
    onEvent: event => events.push(event),
    onReconnected,
    onStatus: status => statuses.push(status),
    createSocket: url => {
      const socket = new FakeSocket(url)
      sockets.push(socket)
      return socket as unknown as WebSocket
    }
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  sockets = []
  statuses = []
  events = []
  onReconnected = vi.fn()
  mint = vi.fn(() =>
    Promise.resolve({ streamUrl: `wss://rebroid.test/ws?token=${sockets.length}`, expiresAt: 'later' })
  )
})

afterEach(() => {
  stop?.()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('virtual machine stream', () => {
  it('mints, opens the socket and goes live on the snapshot', async () => {
    start()
    await flush()
    expect(sockets.map(socket => socket.url)).toEqual(['wss://rebroid.test/ws?token=0'])
    expect(statuses).toEqual([])
    sockets[0]?.send(snapshot)
    expect(statuses).toEqual(['live'])
    expect(events).toEqual([snapshot])
    expect(onReconnected).not.toHaveBeenCalled()
  })

  it('ignores events before the snapshot and heartbeats at any time', async () => {
    start()
    await flush()
    sockets[0]?.send({ kind: 'machine-removed', hostId: 'a', uuid: '1' })
    sockets[0]?.onmessage?.({ data: JSON.stringify({ type: 'heartbeat', at: 'now' }) })
    sockets[0]?.onmessage?.({ data: 'not json' })
    expect(events).toEqual([])
    sockets[0]?.send(snapshot)
    sockets[0]?.send({ kind: 'machine-removed', hostId: 'a', uuid: '1' })
    expect(events).toHaveLength(2)
  })

  it('mints again at once on a normal close and refetches after the new snapshot', async () => {
    start()
    await flush()
    sockets[0]?.send(snapshot)
    await vi.advanceTimersByTimeAsync(3_000)
    sockets[0]?.onclose?.()
    await flush()
    expect(mint).toHaveBeenCalledTimes(2)
    expect(sockets).toHaveLength(2)
    expect(statuses.at(-1)).toBe('reconnecting')
    expect(onReconnected).not.toHaveBeenCalled()
    sockets[1]?.send(snapshot)
    expect(statuses.at(-1)).toBe('live')
    expect(onReconnected).toHaveBeenCalledTimes(1)
  })

  it('backs off from 1.5 s, doubling to 30 s, after errors', async () => {
    start()
    await flush()
    const delays: number[] = []
    for (let attempt = 0; attempt < 7; attempt++) {
      const socket = sockets.at(-1)
      const before = sockets.length
      socket?.onerror?.()
      socket?.onclose?.()
      let waited = 0
      while (sockets.length === before && waited < 40_000) {
        await vi.advanceTimersByTimeAsync(500)
        waited += 500
      }
      delays.push(waited)
    }
    expect(delays).toEqual([1500, 3000, 6000, 12_000, 24_000, 30_000, 30_000])
  })

  it('treats a close before the snapshot as an error', async () => {
    start()
    await flush()
    sockets[0]?.onclose?.()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(sockets).toHaveLength(2)
  })

  it('backs off when the socket closes right after its snapshot', async () => {
    start()
    await flush()
    sockets[0]?.send(snapshot)
    sockets[0]?.onclose?.()
    await flush()
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(2)
    sockets[1]?.send(snapshot)
    sockets[1]?.onclose?.()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(3)
  })

  it('closes a socket that stays silent and reconnects', async () => {
    start()
    await flush()
    sockets[0]?.send(snapshot)
    await vi.advanceTimersByTimeAsync(44_000)
    sockets[0]?.onmessage?.({ data: JSON.stringify({ type: 'heartbeat', at: 'now' }) })
    await vi.advanceTimersByTimeAsync(44_000)
    expect(sockets[0]?.closed).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sockets[0]?.closed).toBe(true)
    expect(statuses.at(-1)).toBe('reconnecting')
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(2)
  })

  it('resets the backoff after a socket stayed up', async () => {
    start()
    await flush()
    sockets[0]?.onclose?.()
    await vi.advanceTimersByTimeAsync(1_500)
    sockets[1]?.onclose?.()
    await vi.advanceTimersByTimeAsync(3_000)
    sockets[2]?.send(snapshot)
    await vi.advanceTimersByTimeAsync(5_000)
    sockets[2]?.onerror?.()
    sockets[2]?.onclose?.()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(4)
  })

  it('backs off when minting fails with another error', async () => {
    mint.mockRejectedValueOnce(failure('upstream_unavailable', 503))
    start()
    await flush()
    expect(sockets).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(1)
  })

  it.each([
    ['unauthenticated', 401],
    ['forbidden', 403],
    ['not_found', 404]
  ] as const)('stops for good on %s', async (code, status) => {
    mint.mockRejectedValue(failure(code, status))
    start()
    await flush()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mint).toHaveBeenCalledTimes(1)
    expect(statuses.at(-1)).toBe('stopped')
  })

  it('stops when a reconnect is refused', async () => {
    start()
    await flush()
    sockets[0]?.send(snapshot)
    mint.mockRejectedValue(failure('forbidden', 403))
    await vi.advanceTimersByTimeAsync(3_000)
    sockets[0]?.onclose?.()
    await flush()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mint).toHaveBeenCalledTimes(2)
    expect(statuses.at(-1)).toBe('stopped')
  })

  it('keeps streaming when the tab is hidden for less than five minutes', async () => {
    start()
    await flush()
    sockets[0]?.send(snapshot)
    setVisibility('hidden')
    await idle(4 * 60_000)
    setVisibility('visible')
    await idle(5 * 60_000)
    expect(sockets[0]?.closed).toBe(false)
    expect(statuses.at(-1)).toBe('live')
  })

  it('pauses after five minutes hidden and resumes with a refetch on visibility', async () => {
    start()
    await flush()
    sockets[0]?.send(snapshot)
    setVisibility('hidden')
    await idle(5 * 60_000)
    expect(sockets[0]?.closed).toBe(true)
    expect(statuses.at(-1)).toBe('paused')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mint).toHaveBeenCalledTimes(1)

    setVisibility('visible')
    await flush()
    expect(mint).toHaveBeenCalledTimes(2)
    sockets[1]?.send(snapshot)
    expect(statuses.at(-1)).toBe('live')
    expect(onReconnected).toHaveBeenCalledTimes(1)
  })

  it('does not reconnect after it is stopped', async () => {
    start()
    await flush()
    sockets[0]?.send(snapshot)
    stop()
    expect(sockets[0]?.closed).toBe(true)
    sockets[0]?.onclose?.()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mint).toHaveBeenCalledTimes(1)
  })
})
