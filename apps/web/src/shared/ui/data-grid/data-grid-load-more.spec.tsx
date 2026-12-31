import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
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
