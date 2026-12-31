import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useInventoryRefresh } from './use-router-refresh'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

it('shapes the refresh for the page refresh button', () => {
  const version = {}
  const { result } = renderHook(() => useInventoryRefresh(version))
  expect(result.current.refreshResult).toEqual({ version, succeeded: true })
  act(() => result.current.onRefresh())
  expect(refresh).toHaveBeenCalled()
})
