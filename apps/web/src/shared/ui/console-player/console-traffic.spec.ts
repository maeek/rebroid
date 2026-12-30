import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchConsoleTraffic } from './console-traffic'

const nextUpdate = new Uint8Array([3, 1, 0, 0, 0, 0, 0, 10, 0, 10])
const wholePicture = new Uint8Array([3, 0, 0, 0, 0, 0, 0, 10, 0, 10])
const key = new Uint8Array([4, 1, 0, 0, 0, 0, 0, 97])

const open = (rate: number | null) => {
  const send = vi.fn()
  const socket = Object.assign(new EventTarget(), { readyState: 1, send }) as unknown as WebSocket
  const limit = { rate }
  return { socket, sent: send, limit, traffic: watchConsoleTraffic(socket, () => limit.rate) }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('watchConsoleTraffic', () => {
  it('asks for every update at once without a limit', () => {
    const { socket, sent } = open(null)
    for (let index = 0; index < 5; index++) socket.send(nextUpdate)
    expect(sent).toHaveBeenCalledTimes(5)
  })

  it('spaces the requests for the next update, and nothing else', () => {
    const { socket, sent } = open(10)
    socket.send(nextUpdate)
    socket.send(nextUpdate)
    expect(sent).toHaveBeenCalledTimes(1)
    socket.send(key)
    socket.send(wholePicture)
    expect(sent.mock.calls.slice(1)).toEqual([[key], [wholePicture]])
    vi.advanceTimersByTime(99)
    expect(sent).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(2)
    expect(sent).toHaveBeenCalledTimes(4)
    expect(sent).toHaveBeenLastCalledWith(nextUpdate)
  })

  it('keeps a waiting request as it was, because noVNC reuses its buffer', () => {
    const { socket, sent } = open(10)
    socket.send(nextUpdate)
    const buffer = nextUpdate.slice()
    socket.send(buffer)
    buffer.fill(9)
    vi.advanceTimersByTime(200)
    expect(sent).toHaveBeenLastCalledWith(nextUpdate)
  })

  it('follows a change of the limit and sends nothing after the socket closed', () => {
    const { socket, sent, limit } = open(1)
    socket.send(nextUpdate)
    limit.rate = null
    socket.send(nextUpdate)
    expect(sent).toHaveBeenCalledTimes(2)
    limit.rate = 1
    socket.send(nextUpdate)
    Object.assign(socket, { readyState: 3 })
    vi.advanceTimersByTime(2000)
    expect(sent).toHaveBeenCalledTimes(2)
  })

  it('counts an update by its fence and answers that at once', () => {
    const { socket, sent, traffic } = open(1)
    const fence = new Uint8Array([248, 0, 0, 0, 0, 0, 0, 1, 1, 7])
    for (let index = 0; index < 3; index++) socket.send(fence)
    expect(sent).toHaveBeenCalledTimes(3)
    expect(traffic.read()).toMatchObject({ updates: 3, delayMs: null })
    socket.send(new Uint8Array([248, 0, 0, 0, 0, 0, 0, 1, 8, 0, 0, 0, 2, 0, 0, 1, 4]))
    expect(traffic.read()).toMatchObject({ updates: 4, delayMs: 260 })
  })

  it('counts what came until it is stopped', () => {
    const { socket, traffic } = open(null)
    const receive = (size: number) => socket.dispatchEvent(new MessageEvent('message', { data: new ArrayBuffer(size) }))
    receive(100)
    receive(20)
    socket.send(nextUpdate)
    expect(traffic.read()).toEqual({ bytes: 120, updates: 1, delayMs: null })
    traffic.stop()
    receive(5)
    expect(traffic.read().bytes).toBe(120)
  })
})
