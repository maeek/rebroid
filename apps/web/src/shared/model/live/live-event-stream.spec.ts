import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { ActionResultError } from '@/shared/actions/action-result'
import { startLiveEventStream, type LiveStreamStatus } from './live-event-stream'
import type { LiveEvent, LiveEventStream, LiveTopic } from '@/shared/contracts/live-events'

class FakeSocket {
  onmessage: ((message: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  closed = false
  readonly sent: unknown[] = []
  constructor(readonly url: string) {}
  close() {
    this.closed = true
  }
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  receive(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }
  ready() {
    this.receive({ type: 'ready' })
  }
  end(code = 1005) {
    this.onclose?.({ code })
  }
}

const failure = (code: 'unauthenticated' | 'forbidden' | 'not_found' | 'upstream_unavailable', status: number) =>
  new ActionResultError({ code, message: code, requestId: 'r', status })

const flush = () => vi.advanceTimersByTimeAsync(0)
const setVisibility = (state: 'hidden' | 'visible') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

/** Passes time the way a live socket does: the orchestrator sends a heartbeat every 15 seconds. */
const idle = async (ms: number) => {
  for (let elapsed = 0; elapsed < ms; elapsed += 15_000) {
    await vi.advanceTimersByTimeAsync(Math.min(15_000, ms - elapsed))
    sockets.at(-1)?.receive({ type: 'heartbeat', at: 'now' })
  }
}

let sockets: FakeSocket[]
let statuses: LiveStreamStatus[]
let mint: Mock<(signal: AbortSignal) => Promise<LiveEventStream>>
let events: LiveEvent[]
let changes: LiveTopic[]
let stop: () => void

const granted = () =>
  Promise.resolve({ streamUrl: `wss://rebroid.test/ws?token=${sockets.length}`, token: `t${mint.mock.calls.length}` })

const start = () => {
  stop = startLiveEventStream({
    mint,
    onEvent: event => events.push(event),
    onChange: topic => changes.push(topic),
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
  changes = []
  mint = vi.fn(granted)
})

afterEach(() => {
  stop?.()
})

describe('live event stream', () => {
  it('closes a socket that stays silent and reconnects', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    await vi.advanceTimersByTimeAsync(44_000)
    sockets[0]?.receive({ type: 'heartbeat', at: 'now' })
    await vi.advanceTimersByTimeAsync(44_000)
    expect(sockets[0]?.closed).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sockets[0]?.closed).toBe(true)
    expect(statuses.at(-1)).toBe('reconnecting')
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(2)
  })

  it('stops when a reconnect is refused', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    mint.mockRejectedValue(failure('forbidden', 403))
    await vi.advanceTimersByTimeAsync(3_000)
    sockets[0]?.end()
    await flush()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mint).toHaveBeenCalledTimes(2)
    expect(statuses.at(-1)).toBe('stopped')
  })

  it('pauses after five minutes hidden and resumes on visibility', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    setVisibility('hidden')
    await idle(5 * 60_000)
    expect(sockets[0]?.closed).toBe(true)
    expect(statuses.at(-1)).toBe('paused')
    mint.mockClear()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mint).not.toHaveBeenCalled()

    setVisibility('visible')
    await flush()
    expect(mint).toHaveBeenCalledTimes(1)
    sockets[1]?.ready()
    expect(statuses.at(-1)).toBe('live')
  })

  it('does not wait for the backoff when the network comes back after the computer woke', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    vi.setSystemTime(Date.now() + 60_000)
    mint.mockRejectedValue(new TypeError('Failed to fetch'))
    window.dispatchEvent(new Event('focus'))
    await flush()
    await vi.advanceTimersByTimeAsync(12_000)
    expect(sockets).toHaveLength(1)

    mint.mockReset().mockImplementation(granted)
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('online'))
    await flush()
    expect(mint).toHaveBeenCalledTimes(1)
    expect(sockets).toHaveLength(2)
    sockets[1]?.ready()
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sockets).toHaveLength(2)
    expect(statuses.at(-1)).toBe('live')
  })

  it('stops when a renewal is refused', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    mint.mockRejectedValue(failure('unauthenticated', 401))
    await idle(45_000)
    expect(sockets[0]?.closed).toBe(true)
    expect(statuses).toEqual(['live', 'stopped'])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mint).toHaveBeenCalledTimes(2)
  })

  it('does not stop the stream for a renewal that failed after its socket closed', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    const late = Promise.withResolvers<LiveEventStream>()
    mint.mockImplementationOnce(() => late.promise)
    await idle(45_000)
    sockets[0]?.end(1012)
    await flush()
    late.reject(failure('forbidden', 403))
    await flush()
    sockets[1]?.ready()
    expect(statuses.at(-1)).toBe('live')
  })
})
