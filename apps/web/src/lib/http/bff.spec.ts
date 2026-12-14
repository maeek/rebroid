import { afterEach, expect, it, vi } from 'vitest'
import { ActionResultError } from '@/shared/actions/action-result'
import { bffFailureError, getBff, readBffFailure, sendBff } from './bff'

afterEach(() => vi.unstubAllGlobals())

it.each([
  (signal: AbortSignal) => getBff('/api/bff/test', signal),
  (signal: AbortSignal) => sendBff('/api/bff/test', {}, 'POST', signal)
])('preserves cancellation through response body consumption', async request => {
  const controller = new AbortController()
  const entered = Promise.withResolvers<void>()
  const body = Promise.withResolvers<unknown>()
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      json() {
        entered.resolve()
        return body.promise
      }
    })
  )
  const pending = request(controller.signal)
  await entered.promise
  const reason = new Error('View closed')
  controller.abort(reason)
  body.reject(reason)
  await expect(pending).rejects.toBe(reason)
})

it('reads an ActionResult failure, or falls back to a plain error', async () => {
  const failure = {
    ok: false,
    requestId: 'request-1',
    error: { message: 'Denied.', code: 'forbidden', requestId: 'request-1' }
  }
  const error = bffFailureError(failure, 'Fallback.')
  expect(error).toBeInstanceOf(ActionResultError)
  expect(error.message).toBe('Denied.')

  const partial = bffFailureError({ error: { message: 'Partial.' } }, 'Fallback.')
  expect(partial).not.toBeInstanceOf(ActionResultError)
  expect(partial.message).toBe('Fallback.')

  const unreadable = await readBffFailure(new Response('not json', { status: 500 }), 'Fallback.')
  expect(unreadable.message).toBe('Fallback.')
})
