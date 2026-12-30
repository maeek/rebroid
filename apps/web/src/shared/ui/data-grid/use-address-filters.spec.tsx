import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openAddress, useAddressPathname } from '@/shared/testing/address-search-params'
import { useAddressFilters, useAddressText } from './use-address-filters'
import { useGridDetails } from './use-grid-details'

vi.mock('next/navigation', async () => ({
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
}))

const choices = { status: ['active', 'disabled'], host: null } as const
const search = () => window.location.search
beforeEach(() => openAddress('/things'))

describe('the filters of a list in the address', () => {
  it('start with what the address names, without what a filter does not know', () => {
    openAddress('/things?status=bogus&host=lab-1')
    const { result } = renderHook(() => useAddressFilters(choices))
    expect(result.current.filters).toEqual({ status: 'all', host: 'lab-1' })
    expect(search()).toBe('?status=bogus&host=lab-1')
  })

  it('change the address and nothing else in it, without a step for Back', () => {
    openAddress('/things?details=a#rows')
    const steps = window.history.length
    const { result } = renderHook(() => useAddressFilters(choices))
    act(() => result.current.setFilters({ status: 'active' }))
    act(() => result.current.setFilters({ host: 'lab-1' }))
    expect(result.current.filters).toEqual({ status: 'active', host: 'lab-1' })
    expect(search()).toBe('?details=a&status=active&host=lab-1')
    expect(window.location.hash).toBe('#rows')

    act(() => result.current.setFilters({ status: 'all' }))
    expect(search()).toBe('?details=a&host=lab-1')
    act(() => result.current.resetFilters())
    expect(result.current.filters).toEqual({ status: 'all', host: 'all' })
    expect(search()).toBe('?details=a')
    expect(window.history.length).toBe(steps)
  })

  it('leave no mark of Next.js on the entry they change, which would make it ignore the new address', () => {
    window.history.replaceState({ __NA: true }, '', '/things')
    const { result } = renderHook(() => useAddressFilters(choices))
    act(() => result.current.setFilters({ status: 'active' }))
    expect(window.history.state).toBeNull()
  })

  it('are cleared together with the text in one step', () => {
    openAddress('/things?q=beta&status=active')
    const { result } = renderHook(() => ({ text: useAddressText(), list: useAddressFilters(choices) }))
    act(() => {
      result.current.text.clearText()
      result.current.list.resetFilters()
    })
    expect(search()).toBe('')
  })

  it('follow Back and links', () => {
    const { result } = renderHook(() => useAddressFilters(choices))
    act(() => result.current.setFilters({ status: 'active' }))
    act(() => openAddress('/things?host=lab-2'))
    expect(result.current.filters).toEqual({ status: 'all', host: 'lab-2' })
    expect(search()).toBe('?host=lab-2')
  })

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

  it('stay out of the address of a list that is not the main one', () => {
    openAddress('/things?status=active')
    const { result } = renderHook(() => useAddressFilters(choices, { local: true }))
    expect(result.current.filters.status).toBe('all')
    act(() => result.current.setFilters({ status: 'disabled' }))
    expect(result.current.filters.status).toBe('disabled')
    expect(search()).toBe('?status=active')
  })
})

describe('the text of a list in the address', () => {
  it('applies once it is submitted and leaves alone what is typed after that', () => {
    const { result } = renderHook(() => useAddressText())
    act(() => result.current.search.onChange('be'))
    expect(search()).toBe('')
    act(() => {
      result.current.search.onSubmit('be')
      result.current.search.onChange('beta')
    })
    expect(result.current.search).toMatchObject({ value: 'beta', applied: 'be' })
    expect(search()).toBe('?q=be')
  })

  it('shows a text from elsewhere, also one that was submitted before', () => {
    const { result } = renderHook(() => useAddressText())
    act(() => result.current.search.onSubmit('beta'))
    act(() => openAddress('/things'))
    expect(result.current.search).toMatchObject({ value: '', applied: '' })
    act(() => openAddress('/things?q=beta'))
    expect(result.current.search).toMatchObject({ value: 'beta', applied: 'beta' })
  })
})
