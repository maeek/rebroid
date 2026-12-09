import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useRunHistoryPages } from './use-run-history-pages'
import type { AutomationRunHistoryRow } from '@/shared/contracts/automation'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const run = (id: string) => ({ id }) as AutomationRunHistoryRow

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
)

const renderPages = (nextCursor: string | null) =>
  renderHook(
    () =>
      useRunHistoryPages({
        firstPage: [run('a'), run('b')],
        nextCursor,
        total: 4,
        workflowId: 'workflow-1',
        query: { q: 'phone', status: 'failed', pageSize: 2 }
      }),
    { wrapper }
  )

describe('useRunHistoryPages', () => {
  beforeEach(() => {
    vi.mocked(getBff).mockReset()
  })

  it('keeps the server page alone when there is nothing more', () => {
    const { result } = renderPages(null)

    expect(result.current.rows.map(item => item.id)).toEqual(['a', 'b'])
    expect(result.current.loadMore).toBeUndefined()
    expect(getBff).not.toHaveBeenCalled()
  })

  it('loads the next page by cursor with the same filters and skips rows already shown', async () => {
    vi.mocked(getBff).mockResolvedValue({
      items: [run('b'), run('c'), run('d')],
      total: 4,
      page: 2,
      pageSize: 2,
      nextCursor: null
    })
    const { result } = renderPages('cursor-1')
    expect(getBff).not.toHaveBeenCalled()

    act(() => result.current.loadMore?.onLoadMore())

    await waitFor(() => expect(result.current.rows.map(item => item.id)).toEqual(['a', 'b', 'c', 'd']))
    const [url] = vi.mocked(getBff).mock.calls[0]
    const params = new URL(url, 'https://rebroid.test').searchParams
    expect(Object.fromEntries(params)).toEqual({
      cursor: 'cursor-1',
      workflowId: 'workflow-1',
      q: 'phone',
      status: 'failed',
      pageSize: '2'
    })
    expect(result.current.loadMore).toMatchObject({ hasMore: false, loading: false, failed: false })
  })

  it('reports a failed page so the grid can offer a retry', async () => {
    vi.mocked(getBff).mockRejectedValue(new Error('offline'))
    const { result } = renderPages('cursor-1')
    act(() => result.current.loadMore?.onLoadMore())
    await waitFor(() => expect(result.current.loadMore?.failed).toBe(true))
    expect(result.current.rows).toHaveLength(2)
  })
})
