import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backoffMs, scheduleReconnect } from './reconnect'

const setVisibility = (state: DocumentVisibilityState) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  document.dispatchEvent(new Event('visibilitychange'))
}
const setOnline = (online: boolean) => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online })
  window.dispatchEvent(new Event(online ? 'online' : 'offline'))
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  setVisibility('visible')
  setOnline(true)
  vi.useRealTimers()
})

it('doubles the pause up to the limit', () => {
  expect([0, 1, 2, 3, 4, 5, 2_000].map(failures => backoffMs(failures, 500, 5_000))).toEqual([
    500, 1_000, 2_000, 4_000, 5_000, 5_000, 5_000
  ])
})

describe('scheduleReconnect', () => {
  it('reconnects once after the pause', () => {
    const reconnect = vi.fn()
    scheduleReconnect(500, reconnect)
    vi.advanceTimersByTime(499)
    expect(reconnect).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    setOnline(true)
    expect(reconnect).toHaveBeenCalledOnce()
  })

  it('waits in a hidden tab and reconnects at once when the tab shows', () => {
    const reconnect = vi.fn()
    setVisibility('hidden')
    scheduleReconnect(500, reconnect)
    vi.advanceTimersByTime(60_000)
    expect(reconnect).not.toHaveBeenCalled()
    setVisibility('visible')
    expect(reconnect).toHaveBeenCalledOnce()
  })

  it('waits offline and reconnects at once when the network returns', () => {
    const reconnect = vi.fn()
    setOnline(false)
    scheduleReconnect(500, reconnect)
    vi.advanceTimersByTime(60_000)
    expect(reconnect).not.toHaveBeenCalled()
    setOnline(true)
    expect(reconnect).toHaveBeenCalledOnce()
  })

  it('does nothing once cancelled', () => {
    const reconnect = vi.fn()
    scheduleReconnect(500, reconnect)()
    vi.advanceTimersByTime(1_000)
    setOnline(true)
    expect(reconnect).not.toHaveBeenCalled()
  })
})
