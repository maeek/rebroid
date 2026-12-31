import { beforeEach, describe, expect, it, vi } from 'vitest'
import { watchConsoleTraffic } from './console-traffic'

const nextUpdate = new Uint8Array([3, 1, 0, 0, 0, 0, 0, 10, 0, 10])

const open = (rate: number | null) => {
  const send = vi.fn()
  const socket = Object.assign(new EventTarget(), { readyState: 1, send }) as unknown as WebSocket
  const limit = { rate }
  return { socket, sent: send, limit, traffic: watchConsoleTraffic(socket, () => limit.rate) }
}

beforeEach(() => {
  vi.useFakeTimers()
})

describe('watchConsoleTraffic', () => {
  it('keeps a waiting request as it was, because noVNC reuses its buffer', () => {
    const { socket, sent } = open(10)
    socket.send(nextUpdate)
    const buffer = nextUpdate.slice()
    socket.send(buffer)
    buffer.fill(9)
    vi.advanceTimersByTime(200)
    expect(sent).toHaveBeenLastCalledWith(nextUpdate)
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
})
