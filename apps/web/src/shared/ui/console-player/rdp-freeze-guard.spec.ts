import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFreezeGuard, freezeAfterMs } from './rdp-freeze-guard'

const setup = () => {
  const refresh = vi.fn()
  const giveUp = vi.fn()
  return { refresh, giveUp, guard: createFreezeGuard({ refresh, giveUp }) }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('createFreezeGuard', () => {
  it('asks for the whole picture, and gives up when that brings none either', () => {
    const { guard, refresh, giveUp } = setup()
    guard.used()
    vi.advanceTimersByTime(freezeAfterMs - 1)
    expect(refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(refresh).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(freezeAfterMs - 1)
    expect(giveUp).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(giveUp).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('leaves a desktop alone that nobody uses', () => {
    const { refresh, giveUp } = setup()
    vi.advanceTimersByTime(freezeAfterMs * 10)
    expect(refresh).not.toHaveBeenCalled()
    expect(giveUp).not.toHaveBeenCalled()
  })

  it('rests with every picture, also one that the refresh brought', () => {
    const { guard, refresh, giveUp } = setup()
    guard.used()
    vi.advanceTimersByTime(freezeAfterMs - 1)
    guard.painted()
    vi.advanceTimersByTime(freezeAfterMs)
    expect(refresh).not.toHaveBeenCalled()

    guard.used()
    vi.advanceTimersByTime(freezeAfterMs)
    expect(refresh).toHaveBeenCalledTimes(1)
    guard.painted()
    vi.advanceTimersByTime(freezeAfterMs * 2)
    expect(giveUp).not.toHaveBeenCalled()
  })

  it('counts from the first input, so typing on does not put it off', () => {
    const { guard, refresh } = setup()
    guard.used()
    vi.advanceTimersByTime(freezeAfterMs - 1)
    guard.used()
    vi.advanceTimersByTime(1)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('stops with its session', () => {
    const { guard, refresh } = setup()
    guard.used()
    guard.stop()
    vi.advanceTimersByTime(freezeAfterMs * 2)
    expect(refresh).not.toHaveBeenCalled()
  })
})
