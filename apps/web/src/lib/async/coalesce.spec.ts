import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { coalesce } from './coalesce'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

it('runs the first call at once and a burst after it once more', async () => {
  const task = vi.fn()
  const { trigger } = coalesce(task, 2_000)

  trigger()
  expect(task).toHaveBeenCalledTimes(1)
  trigger()
  trigger()
  await wait(1_999)
  expect(task).toHaveBeenCalledTimes(1)
  await wait(1)
  expect(task).toHaveBeenCalledTimes(2)

  await wait(60_000)
  expect(task).toHaveBeenCalledTimes(2)
  trigger()
  expect(task).toHaveBeenCalledTimes(3)
})

it('never runs twice at the same time, however long a run takes', async () => {
  const slow = Promise.withResolvers<void>()
  const task = vi.fn().mockReturnValueOnce(slow.promise)
  const { trigger } = coalesce(task, 2_000)

  trigger()
  trigger()
  await wait(10_000)
  expect(task).toHaveBeenCalledTimes(1)
  slow.resolve()
  await wait(0)
  expect(task).toHaveBeenCalledTimes(2)
})

it.each([
  ['throws', () => Promise.reject(new Error('failed'))],
  [
    'throws at once',
    () => {
      throw new Error('failed')
    }
  ]
])('goes on after a run that %s', async (_, failure) => {
  const task = vi.fn().mockImplementationOnce(failure)
  const { trigger } = coalesce(task, 2_000)

  trigger()
  trigger()
  await wait(1_999)
  expect(task).toHaveBeenCalledTimes(1)
  await wait(1)
  expect(task).toHaveBeenCalledTimes(2)
})

it('does not run again once it is canceled', async () => {
  const task = vi.fn()
  const { trigger, cancel } = coalesce(task, 2_000)

  trigger()
  trigger()
  cancel()
  await wait(5_000)
  trigger()

  expect(task).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})
