import { act, renderHook } from '@testing-library/react'
import { unstable_rethrow } from 'next/navigation'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { actionError, unwrapActionResult } from '@/shared/actions/action-result'
import { useAction } from './use-action'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const refused = async () =>
  unwrapActionResult(actionError({ message: 'The host is busy.', code: 'conflict' }, 'request-1'))

beforeEach(() => vi.clearAllMocks())

it('is pending until the operation settles, and ignores a second call meanwhile', async () => {
  const { result } = renderHook(() => useAction<string>())
  const work = Promise.withResolvers<void>()
  const second = vi.fn()
  let first: Promise<boolean>
  act(() => {
    first = result.current.run(() => work.promise, { key: 'disk' })
  })
  expect(result.current).toMatchObject({ pending: true, pendingKey: 'disk' })
  await act(async () => expect(await result.current.run(second, { key: 'other' })).toBe(false))
  expect(second).not.toHaveBeenCalled()
  expect(result.current.pendingKey).toBe('disk')
  await act(async () => {
    work.resolve()
    expect(await first).toBe(true)
  })
  expect(result.current).toMatchObject({ pending: false, pendingKey: undefined })
})

it('ignores the second of two calls in one tick', async () => {
  const { result } = renderHook(() => useAction())
  const operation = vi.fn(async () => undefined)
  await act(async () => {
    const { run } = result.current
    expect(await Promise.all([run(operation), run(operation)])).toEqual([true, false])
  })
  expect(operation).toHaveBeenCalledOnce()
})

it('keeps a failure until the next run or until it is cleared', async () => {
  const { result } = renderHook(() => useAction())
  await act(async () => expect(await result.current.run(refused)).toBe(false))
  expect(result.current.failure).toMatchObject({ requestId: 'request-1', details: { code: 'conflict' } })
  expect(result.current.failure?.message).toMatch(/The host is busy\..*request-1/)
  expect(result.current.pending).toBe(false)
  expect(toast).not.toHaveBeenCalled()

  await act(async () => expect(await result.current.run(async () => undefined)).toBe(true))
  expect(result.current.failure).toBeNull()

  await act(() => result.current.run(() => Promise.reject(new Error('')), { fallback: 'Could not save.' }))
  expect(result.current.failure).toEqual({ message: 'Could not save.' })
  act(() => result.current.clearFailure())
  expect(result.current.failure).toBeNull()
})

it('shows a failure as a toast when it has a title', async () => {
  const { result } = renderHook(() => useAction())
  await act(() => result.current.run(refused, { failed: 'Could not start' }))
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Could not start', detail: 'The host is busy.', variant: 'danger' })
  )
  expect(result.current.failure).toBeNull()
})

it('leaves a failure to a caller that handles it', async () => {
  const { result } = renderHook(() => useAction())
  const failed = vi.fn()
  const cause = new Error('Offline')
  await act(() => result.current.run(() => Promise.reject(cause), { failed }))
  expect(failed).toHaveBeenCalledWith(cause)
  expect(result.current.failure).toBeNull()
  expect(toast).not.toHaveBeenCalled()
})

it('passes a redirect of Next on to its router and shows no failure', async () => {
  const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' })
  expect(() => unstable_rethrow(redirect)).toThrow(redirect)
  const { result } = renderHook(() => useAction())
  await act(async () => {
    await expect(result.current.run(() => Promise.reject(redirect), { failed: 'Could not start' })).rejects.toBe(
      redirect
    )
  })
  expect(result.current).toMatchObject({ pending: false, failure: null })
  expect(toast).not.toHaveBeenCalled()
})
