import { afterEach, describe, expect, it, vi } from 'vitest'
import { settleWithin } from './settle-within'

describe('settleWithin', () => {
  afterEach(() => vi.useRealTimers())

  it('returns a value that arrives in time', async () => {
    await expect(settleWithin(Promise.resolve(3), 100)).resolves.toEqual({ value: 3 })
  })

  it('gives up on a slow promise and treats a rejection as no value', async () => {
    vi.useFakeTimers()
    const slow = settleWithin(new Promise(() => {}), 100)
    await vi.advanceTimersByTimeAsync(100)
    await expect(slow).resolves.toBeUndefined()
    await expect(settleWithin(Promise.reject(new Error('down')), 100)).resolves.toBeUndefined()
  })
})
