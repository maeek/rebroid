import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useAppendedPages } from './use-appended-pages'

type Item = { id: string }

const items = (from: number, count: number): Item[] =>
  Array.from({ length: count }, (_, index) => ({ id: `item-${from + index}` }))

const setup = ({ enabled = true, total = 7 } = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  // Page 1 repeats the last row of page 0, as an offset page does when a new row arrives.
  const fetchPage = vi.fn((pageIndex: number) =>
    Promise.resolve({
      items:
        pageIndex === 1
          ? [{ id: 'item-2' }, ...items(3, 2)]
          : items(pageIndex * 3, 3).filter((_, i) => pageIndex * 3 + i < total),
      total
    })
  )
  const view = renderHook(
    ({ firstPage }: { firstPage: Item[] }) =>
      useAppendedPages({
        enabled,
        queryKey: ['items'],
        firstPage,
        pageIndex: 0,
        pageSize: 3,
        total,
        getId: item => item.id,
        fetchPage: pageIndex => fetchPage(pageIndex),
        itemLabel: 'items'
      }),
    { wrapper, initialProps: { firstPage: items(0, 3) } }
  )
  return { ...view, fetchPage }
}

describe('useAppendedPages', () => {
  it('keeps the pager on desktop and fetches nothing', () => {
    const { result, fetchPage } = setup({ enabled: false })
    expect(result.current.loadMore).toBeUndefined()
    expect(result.current.rows).toHaveLength(3)
    expect(fetchPage).not.toHaveBeenCalled()
  })

  it('has nothing to load when the first page holds every row', () => {
    const { result } = setup({ total: 3 })
    expect(result.current.loadMore).toBeUndefined()
  })

  it('appends later pages on request, skips repeated rows and stops at the total', async () => {
    const { result, fetchPage } = setup()
    expect(result.current.loadMore).toMatchObject({ hasMore: true, loading: false, total: 7 })

    act(() => result.current.loadMore?.onLoadMore())
    await waitFor(() => expect(result.current.rows).toHaveLength(5))
    expect(result.current.rows.map(item => item.id)).toEqual(['item-0', 'item-1', 'item-2', 'item-3', 'item-4'])
    expect(fetchPage).toHaveBeenLastCalledWith(1)
    expect(result.current.loadMore?.hasMore).toBe(true)

    act(() => result.current.loadMore?.onLoadMore())
    await waitFor(() => expect(result.current.rows).toHaveLength(6))
    expect(fetchPage).toHaveBeenLastCalledWith(2)
    expect(result.current.loadMore?.hasMore).toBe(false)
  })

  it('refetches the loaded pages when the first page refreshes', async () => {
    const { result, rerender, fetchPage } = setup()
    act(() => result.current.loadMore?.onLoadMore())
    await waitFor(() => expect(result.current.rows).toHaveLength(5))
    fetchPage.mockClear()

    rerender({ firstPage: items(0, 3) })
    await waitFor(() => expect(fetchPage).toHaveBeenCalledWith(1))
    expect(result.current.rows).toHaveLength(5)
  })
})
