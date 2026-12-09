import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DataGridPagination } from './data-grid-pagination'

describe('DataGridPagination', () => {
  it('leaves the empty state as the final content when there are no results', () => {
    const { container } = render(
      <DataGridPagination
        pageIndex={0}
        pageSize={20}
        totalItems={0}
        onPageIndexChange={vi.fn()}
      />
    )

    expect(container).toBeEmptyDOMElement()
  })

  it('shows just the count when the results fit one page', () => {
    render(
      <DataGridPagination
        pageIndex={0}
        pageSize={20}
        totalItems={2}
        itemLabels={{ singular: 'workflow', plural: 'workflows' }}
        onPageIndexChange={vi.fn()}
      />
    )

    expect(screen.getByText('2 workflows')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument()
  })

  it('offers page navigation without a page size choice', () => {
    const onPageIndexChange = vi.fn()
    render(
      <DataGridPagination
        pageIndex={1}
        pageSize={20}
        totalItems={150}
        onPageIndexChange={onPageIndexChange}
      />
    )

    expect(screen.getByText('21–40 of 150')).toBeVisible()
    expect(screen.queryByRole('combobox', { name: 'Rows per page' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(onPageIndexChange).toHaveBeenCalledExactlyOnceWith(2)
  })

  it('asks for the next page when the pointer or focus reaches Next, but not on the last page', () => {
    const onPrefetchPage = vi.fn()
    const { rerender } = render(
      <DataGridPagination
        pageIndex={1}
        pageSize={20}
        totalItems={70}
        onPageIndexChange={vi.fn()}
        onPrefetchPage={onPrefetchPage}
      />
    )

    const next = screen.getByRole('button', { name: 'Next page' })
    fireEvent.pointerEnter(next)
    fireEvent.focus(next)
    expect(onPrefetchPage).toHaveBeenCalledTimes(2)
    expect(onPrefetchPage).toHaveBeenLastCalledWith(2)

    onPrefetchPage.mockClear()
    rerender(
      <DataGridPagination
        pageIndex={3}
        pageSize={20}
        totalItems={70}
        onPageIndexChange={vi.fn()}
        onPrefetchPage={onPrefetchPage}
      />
    )
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Next page' }))
    expect(onPrefetchPage).not.toHaveBeenCalled()
  })
})
