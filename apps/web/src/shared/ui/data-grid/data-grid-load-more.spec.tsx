import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DataGrid } from './data-grid'
import type { DataGridColumnDef } from './data-grid-features'
import type { DataGridLoadMore } from './data-grid-load-more'

type TestRow = { id: string; name: string }

const rows: TestRow[] = Array.from({ length: 5 }, (_, index) => ({ id: `row-${index}`, name: `Row ${index}` }))
const columns: DataGridColumnDef<TestRow>[] = [{ accessorKey: 'name', header: 'Name' }]

const renderGrid = (loadMore: DataGridLoadMore) =>
  render(
    <DataGrid
      columns={columns}
      data={rows}
      getRowId={row => row.id}
      loadMore={loadMore}
    />
  )

describe('DataGrid load more', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows progress and loads the next page from its button', () => {
    const onLoadMore = vi.fn()
    renderGrid({ hasMore: true, loading: false, onLoadMore, total: 1204, itemLabel: 'events' })

    expect(screen.getByText('Showing 5 of 1,204 events')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })

  it('stops after a failed page until the user retries', () => {
    const onLoadMore = vi.fn()
    renderGrid({ hasMore: true, loading: false, failed: true, onLoadMore })

    expect(screen.getByText('Couldn’t load more.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })

  it('shows the next page placeholders at the end of the table, inside the grid', () => {
    renderGrid({ hasMore: true, loading: true, onLoadMore: vi.fn() })

    const table = screen.getByRole('table')
    const placeholders = screen.getAllByTestId('data-grid-more-row')
    expect(placeholders).toHaveLength(3)
    for (const row of placeholders) expect(table).toContainElement(row)
    expect(screen.queryAllByTestId('data-grid-skeleton-row')).toHaveLength(0)
  })

  it('disables the button while a page loads and hides the footer when everything is loaded', () => {
    const { rerender } = renderGrid({ hasMore: true, loading: true, onLoadMore: vi.fn() })
    expect(screen.getByRole('button', { name: 'Loading…' })).toBeDisabled()

    rerender(
      <DataGrid
        columns={columns}
        data={rows}
        getRowId={row => row.id}
        loadMore={{ hasMore: false, loading: false, onLoadMore: vi.fn() }}
      />
    )
    expect(screen.queryByRole('button', { name: /Load/ })).not.toBeInTheDocument()
  })

  it('loads on its own when the end of a page-scrolled list comes near', () => {
    let notify: IntersectionObserverCallback = () => undefined
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          notify = callback
        }
        observe() {}
        disconnect() {}
      }
    )
    const onLoadMore = vi.fn()
    renderGrid({ hasMore: true, loading: false, onLoadMore })

    notify([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })
})
