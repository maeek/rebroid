import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useInventoryRefresh, useRouterRefresh } from './use-router-refresh'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

it('refreshes the router inside a transition', () => {
  const { result } = renderHook(useRouterRefresh)
  expect(result.current.isRefreshing).toBe(false)
  act(() => result.current.refresh())
  expect(refresh).toHaveBeenCalledOnce()
  expect(result.current.isRefreshing).toBe(false)
})

it('shapes the refresh for the page refresh button', () => {
  const version = {}
  const { result } = renderHook(() => useInventoryRefresh(version))
  expect(result.current.refreshResult).toEqual({ version, succeeded: true })
  act(() => result.current.onRefresh())
  expect(refresh).toHaveBeenCalled()
})

it('refreshes until the last read of the page has answered, and has failed without one', () => {
  const { result, rerender } = renderHook(({ version, reading }) => useInventoryRefresh(version, reading), {
    initialProps: { version: {} as object | undefined, reading: true }
  })
  expect(result.current.isRefreshing).toBe(true)
  rerender({ version: undefined, reading: false })
  expect(result.current).toMatchObject({ isRefreshing: false, refreshResult: { succeeded: false } })
})
