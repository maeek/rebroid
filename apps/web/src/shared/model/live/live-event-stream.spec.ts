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

const snapshot: LiveEvent = { kind: 'snapshot', hosts: [], machines: [] }
const removal: LiveEvent = { kind: 'machine-removed', hostId: 'a', uuid: '1' }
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
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('live event stream', () => {
  it('mints, opens the socket and is live once the orchestrator is ready', async () => {
    start()
    await flush()
    expect(sockets.map(socket => socket.url)).toEqual(['wss://rebroid.test/ws?token=0'])
    expect(statuses).toEqual([])
    sockets[0]?.ready()
    expect(statuses).toEqual(['live'])
    expect(events).toEqual([])
    sockets[0]?.receive({ type: 'event', event: snapshot })
    sockets[0]?.receive({ type: 'event', event: removal })
    expect(events).toEqual([snapshot, removal])
  })

  it('passes on what changed', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    sockets[0]?.receive({ type: 'changed', topic: 'restore' })
    sockets[0]?.receive({ type: 'changed', topic: 'features' })
    expect(changes).toEqual(['restore', 'features'])
    expect(events).toEqual([])
  })

  it('ignores events before it is ready, and frames it does not know', async () => {
    start()
    await flush()
    sockets[0]?.receive({ type: 'event', event: removal })
    sockets[0]?.receive({ type: 'changed', topic: 'restore' })
    sockets[0]?.ready()
    for (const frame of [
      { type: 'heartbeat', at: 'now' },
      { type: 'later' },
      { type: 'event' },
      { type: 'changed' },
      {}
    ])
      sockets[0]?.receive(frame)
    sockets[0]?.onmessage?.({ data: 'not json' })
    sockets[0]?.onmessage?.({ data: 'null' })
    expect(events).toEqual([])
    expect(changes).toEqual([])
    expect(statuses).toEqual(['live'])
  })

  it('mints again at once on a normal close', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    await vi.advanceTimersByTimeAsync(3_000)
    sockets[0]?.end()
    await flush()
    expect(mint).toHaveBeenCalledTimes(2)
    expect(sockets).toHaveLength(2)
    expect(statuses.at(-1)).toBe('reconnecting')
    sockets[1]?.ready()
    expect(statuses.at(-1)).toBe('live')
  })

  it('backs off from 1.5 s, doubling to 30 s, after errors', async () => {
    start()
    await flush()
    const delays: number[] = []
    for (let attempt = 0; attempt < 7; attempt++) {
      const socket = sockets.at(-1)
      const before = sockets.length
      socket?.onerror?.()
      socket?.end()
      let waited = 0
      while (sockets.length === before && waited < 40_000) {
        await vi.advanceTimersByTimeAsync(500)
        waited += 500
      }
      delays.push(waited)
    }
    expect(delays).toEqual([1500, 3000, 6000, 12_000, 24_000, 30_000, 30_000])
  })

  it('treats a close before it is ready as an error', async () => {
    start()
    await flush()
    sockets[0]?.end()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(sockets).toHaveLength(2)
  })

  it('backs off when the socket closes right after it is ready', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    sockets[0]?.end()
    await flush()
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(2)
    sockets[1]?.ready()
    sockets[1]?.end()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(sockets).toHaveLength(3)
  })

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

  it('resets the backoff after a socket stayed up', async () => {
    start()
    await flush()
    sockets[0]?.end()
    await vi.advanceTimersByTimeAsync(1_500)
    sockets[1]?.end()
    await vi.advanceTimersByTimeAsync(3_000)
    sockets[2]?.ready()
    await vi.advanceTimersByTimeAsync(5_000)
    sockets[2]?.onerror?.()
    sockets[2]?.end()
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
    sockets[0]?.ready()
    mint.mockRejectedValue(failure('forbidden', 403))
    await vi.advanceTimersByTimeAsync(3_000)
    sockets[0]?.end()
    await flush()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mint).toHaveBeenCalledTimes(2)
    expect(statuses.at(-1)).toBe('stopped')
  })

  it('keeps streaming when the tab is hidden for less than five minutes', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    setVisibility('hidden')
    await idle(4 * 60_000)
    setVisibility('visible')
    await idle(5 * 60_000)
    expect(sockets[0]?.closed).toBe(false)
    expect(statuses.at(-1)).toBe('live')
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

  it.each([
    ['the tab is shown', () => setVisibility('visible')],
    ['the window gets the focus', () => window.dispatchEvent(new Event('focus'))],
    ['the network is back', () => window.dispatchEvent(new Event('online'))]
  ])('reconnects at once after the computer slept, when %s', async (_, wake) => {
    start()
    await flush()
    sockets[0]?.ready()
    await idle(15_000)
    wake()
    vi.setSystemTime(Date.now() + 44_000)
    wake()
    expect(sockets[0]?.closed).toBe(false)

    // The clock went on, the timers did not.
    vi.setSystemTime(Date.now() + 1_000)
    wake()
    expect(sockets[0]?.closed).toBe(true)
    expect(statuses.at(-1)).toBe('reconnecting')
    await flush()
    expect(sockets).toHaveLength(2)
    sockets[1]?.ready()
    wake()
    await idle(60_000)
    expect(sockets).toHaveLength(2)
    expect(statuses).toEqual(['live', 'reconnecting', 'live'])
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

  it('does not reconnect after it is stopped', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    stop()
    expect(sockets[0]?.closed).toBe(true)
    sockets[0]?.end()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mint).toHaveBeenCalledTimes(1)
  })

  it('renews the open socket every 45 seconds', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    await idle(180_000)
    expect(sockets).toHaveLength(1)
    expect(sockets[0]?.sent).toEqual(['t2', 't3', 't4', 't5'].map(token => ({ type: 'renew', token })))
    expect(statuses).toEqual(['live'])
  })

  it('counts the 45 seconds from before the token was asked for, whatever time the server says it is', async () => {
    vi.setSystemTime(new Date('2001-01-01T00:00:00Z'))
    const answer = mint.getMockImplementation()!
    mint.mockImplementation(async signal => {
      await new Promise(resolve => setTimeout(resolve, 8_000))
      return answer(signal)
    })
    start()
    await vi.advanceTimersByTimeAsync(8_000)
    await vi.advanceTimersByTimeAsync(4_000)
    sockets[0]?.ready()
    await vi.advanceTimersByTimeAsync(32_999)
    expect(mint).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(mint).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(8_000)
    sockets[0]?.receive({ type: 'heartbeat', at: '2099-01-01T00:00:00Z' })
    expect(sockets[0]?.sent).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(36_999)
    expect(mint).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(mint).toHaveBeenCalledTimes(3)
  })

  it('tries a failed renewal again while the socket is open', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    mint.mockRejectedValueOnce(failure('upstream_unavailable', 503))
    await idle(45_000)
    expect(sockets[0]?.sent).toEqual([])
    await vi.advanceTimersByTimeAsync(5_000)
    expect(sockets[0]?.sent).toEqual([{ type: 'renew', token: 't3' }])
    expect(statuses).toEqual(['live'])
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

  it('drops a renewal that was under way when its socket closed', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    const late = Promise.withResolvers<LiveEventStream>()
    let renewing: AbortSignal | undefined
    mint.mockImplementationOnce(signal => {
      renewing = signal
      return late.promise
    })
    await idle(45_000)
    expect(renewing?.aborted).toBe(false)

    sockets[0]?.end(1008)
    await flush()
    expect(renewing?.aborted).toBe(true)
    expect(sockets).toHaveLength(2)
    sockets[1]?.ready()
    late.resolve({ streamUrl: 'wss://rebroid.test/late', token: 'late' })
    await idle(45_000)
    expect(sockets).toHaveLength(2)
    expect(sockets[0]?.sent).toEqual([])
    expect(sockets[1]?.sent).toEqual([{ type: 'renew', token: 't4' }])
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

  it('backs off when the orchestrator asks to try again later', async () => {
    start()
    await flush()
    sockets[0]?.ready()
    await vi.advanceTimersByTimeAsync(3_000)
    sockets[0]?.end(1013)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(mint).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(mint).toHaveBeenCalledTimes(2)
  })
})
