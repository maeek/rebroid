import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { streamed } from './streamed'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it('gives the value of a read that is quick', async () => {
  await expect(streamed(Promise.resolve('rows'))).resolves.toEqual({ value: 'rows' })
  expect(vi.getTimerCount()).toBe(0)
})

it('hands on a read that is slow, which goes on by itself', async () => {
  const read = new Promise<string>(resolve => setTimeout(() => resolve('rows'), 5_000))
  const source = streamed(read)
  await vi.advanceTimersByTimeAsync(100)
  const answer = await source
  if (!('pending' in answer)) throw new Error('The page waited for the read')
  await vi.advanceTimersByTimeAsync(5_000)
  await expect(answer.pending).resolves.toBe('rows')
})

it('fails the page when the read fails at once', async () => {
  const refused = new Error('refused')
  await expect(streamed(Promise.reject(refused))).rejects.toBe(refused)
})
