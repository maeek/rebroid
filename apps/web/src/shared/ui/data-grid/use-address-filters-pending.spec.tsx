import { useTransition } from 'react'
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useAddressFilters } from './use-address-filters'

// Next.js holds a new address back until a refresh that is under way has ended.
const next = vi.hoisted(() => ({ query: '' }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(next.query) }))

const choices = { status: ['active'], host: null } as const

it('takes over a link that was followed before Next.js had the new address', async () => {
  window.history.replaceState(null, '', '/things')
  let finish = () => {}
  const { result } = renderHook(() => ({
    list: useAddressFilters(choices),
    refresh: useTransition()
  }))
  act(() =>
    result.current.refresh[1](async () => {
      await new Promise<void>(resolve => {
        finish = resolve
      })
    })
  )
  act(() => result.current.list.setFilters({ status: 'active' }))
  expect(result.current.list.filters.status).toBe('active')
  expect(window.location.search).toBe('?status=active')

  // The query was empty before, and is empty again.
  window.history.pushState(null, '', '/things')
  await act(async () => finish())
  expect(result.current.list.filters.status).toBe('all')
  expect(window.location.search).toBe('')
})
