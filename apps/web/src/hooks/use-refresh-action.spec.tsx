import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useRefreshAction, useRefreshResult } from './use-refresh-action'

it('tracks a refresh and bumps the result once it finishes', async () => {
  const pending = Promise.withResolvers<boolean>()
  const { result } = renderHook(() => useRefreshAction(() => pending.promise))
  expect(result.current.refreshResult).toEqual({ version: 0, succeeded: false })
  let refreshing: Promise<void>
  act(() => {
    refreshing = result.current.refresh()
  })
  expect(result.current.refreshing).toBe(true)
  await act(async () => {
    pending.resolve(true)
    await refreshing
  })
  expect(result.current.refreshing).toBe(false)
  expect(result.current.refreshResult).toEqual({ version: 1, succeeded: true })
})

it('reports a refresh that returns false as failed and treats no outcome as success', async () => {
  const outcomes: Array<boolean | void> = [false, undefined]
  const { result } = renderHook(() => useRefreshAction(async () => outcomes.shift()))
  await act(() => result.current.refresh())
  expect(result.current.refreshResult).toEqual({ version: 1, succeeded: false })
  await act(() => result.current.refresh())
  expect(result.current.refreshResult).toEqual({ version: 2, succeeded: true })
})

it('stops without a new result when the refresh throws', async () => {
  const { result } = renderHook(() =>
    useRefreshAction(() => {
      throw new Error('offline')
    })
  )
  await act(() => expect(result.current.refresh()).rejects.toThrow('offline'))
  expect(result.current.refreshing).toBe(false)
  expect(result.current.refreshResult).toEqual({ version: 0, succeeded: false })
})

it('completes a refresh started elsewhere', () => {
  const { result } = renderHook(useRefreshResult)
  act(() => result.current.start())
  expect(result.current.refreshing).toBe(true)
  act(() => result.current.complete(true))
  expect(result.current.refreshing).toBe(false)
  expect(result.current.refreshResult).toEqual({ version: 1, succeeded: true })
})
