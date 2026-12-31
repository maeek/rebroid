import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { waitForApplicationStop } from './wait-for-application-stop'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const app = (lifecycleStage: string, currentStatus = 'stopped', message: string | null = null) =>
  ({ status: { lifecycleStage, currentStatus, message } }) as never

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.mocked(getBff).mockReset()
})

it('reports a stop that failed in the background', async () => {
  vi.mocked(getBff).mockResolvedValueOnce(app('error', 'error', 'Could not stop the app.'))
  const waiting = waitForApplicationStop('app-1', { lifecycleStage: 'stopping' })
  // oxlint-disable-next-line jest/valid-expect -- awaited below, once the rejection can happen
  const failed = expect(waiting).rejects.toThrow('Could not stop the app.')
  await vi.advanceTimersByTimeAsync(1000)
  await failed
})

it('stops waiting when aborted', async () => {
  const controller = new AbortController()
  const waiting = waitForApplicationStop('app-1', { lifecycleStage: 'stopping' }, controller.signal)
  // oxlint-disable-next-line jest/valid-expect -- awaited below, once the rejection can happen
  const aborted = expect(waiting).rejects.toThrow()
  controller.abort(new Error('closed'))
  await aborted
  expect(getBff).not.toHaveBeenCalled()
})
