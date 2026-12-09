import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DataGridId } from './data-grid-cells'
import { DataGridEmptyContext } from './data-grid-empty-state'
import { DataGridFilteredFooter } from './data-grid-filtered-footer'
import { setGridDensity, useGridDensity } from './use-grid-density'

afterEach(() => window.localStorage.clear())

describe('DataGridFilteredFooter', () => {
  const renderFooter = (filters: { hasSearch: boolean; hasFilters: boolean }, total?: number) => {
    const clearSearch = vi.fn()
    const clearFilters = vi.fn()
    render(
      <DataGridEmptyContext.Provider value={{ ...filters, disabled: false, clearSearch, clearFilters }}>
        <DataGridFilteredFooter
          count={3}
          total={total}
        />
      </DataGridEmptyContext.Provider>
    )
    return { clearSearch, clearFilters }
  }

  it('counts matches against the whole list and clears search and filters together', () => {
    const { clearSearch, clearFilters } = renderFooter({ hasSearch: true, hasFilters: true }, 12)
    expect(screen.getByText('3 of 12')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(clearSearch).toHaveBeenCalledOnce()
    expect(clearFilters).toHaveBeenCalledOnce()
  })

  it('says how many match when the whole count is unknown', () => {
    renderFooter({ hasSearch: false, hasFilters: true })
    expect(screen.getByText('3 matching')).toBeVisible()
  })

  it('stays out of an unfiltered list', () => {
    renderFooter({ hasSearch: false, hasFilters: false })
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
  })
})

describe('DataGridId', () => {
  it('shows twelve characters and keeps the full value for hover and copy', () => {
    render(<DataGridId value='sha256:0123456789abcdef' />)
    expect(screen.getByText('sha256:01234')).toHaveAttribute('title', 'sha256:0123456789abcdef')
    expect(screen.getByRole('button', { name: 'Copy ID' })).toBeInTheDocument()
  })
})

describe('useGridDensity', () => {
  it('shares one remembered density across grids', () => {
    const { result: first } = renderHook(() => useGridDensity())
    const { result: second } = renderHook(() => useGridDensity())
    expect(first.current).toBe('comfortable')

    act(() => setGridDensity('compact'))
    expect(first.current).toBe('compact')
    expect(second.current).toBe('compact')
    expect(window.localStorage.getItem('rebroid.grid-density')).toBe('compact')

    act(() => setGridDensity('comfortable'))
    expect(first.current).toBe('comfortable')
  })
})
