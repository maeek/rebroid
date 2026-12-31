import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openAddress, useAddressPathname } from '@/shared/testing/address-search-params'
import { useAddressFilters } from './use-address-filters'
import { useGridDetails } from './use-grid-details'

vi.mock('next/navigation', async () => ({
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
}))

const choices = { status: ['active', 'disabled'], host: null } as const
const search = () => window.location.search
beforeEach(() => openAddress('/things'))

describe('the filters of a list in the address', () => {
  it.each([
    ['Back', () => window.history.back()],
    ['its button', (close: () => void) => close()]
  ])('stay as chosen when %s closes the details of a row', async (_, leave) => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const { result } = renderHook(() => ({ details: useGridDetails(), list: useAddressFilters(choices) }))
    act(() => result.current.details?.open('a'))
    expect(search()).toBe('?details=a')
    act(() => result.current.list.setFilters({ status: 'active' }))
    expect(search()).toBe('?details=a&status=active')

    act(() => leave(() => result.current.details?.close()))
    await waitFor(() => expect(search()).toBe('?status=active'))
    expect(result.current.details?.openId).toBeNull()
    expect(result.current.list.filters.status).toBe('active')
    // A link to the page is another step, and starts anew.
    act(() => window.history.pushState(null, '', '/things'))
    expect(result.current.list.filters.status).toBe('all')
    vi.unstubAllGlobals()
  })

  it('stay as chosen when Back closes details that have a path of their own', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
    const hrefFor = (id: string | null) => `/things${id ? `/${id}` : ''}${window.location.search}`
    const { result } = renderHook(() => {
      const openId = useAddressPathname().split('/')[2] ?? null
      return { details: useGridDetails({ openId, hrefFor }), list: useAddressFilters(choices) }
    })
    act(() => result.current.details?.open('a'))
    act(() => result.current.list.setFilters({ status: 'active' }))
    expect(window.location.pathname + search()).toBe('/things/a?status=active')

    act(() => window.history.back())
    await waitFor(() => expect(window.location.pathname + search()).toBe('/things?status=active'))
    expect(result.current.details?.openId).toBeNull()
    expect(result.current.list.filters.status).toBe('active')
    vi.unstubAllGlobals()
  })
})
