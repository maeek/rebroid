import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DataGridEmptyContext } from './data-grid-empty-state'
import { DataGridFilteredFooter } from './data-grid-filtered-footer'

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

  it('says how many match when the whole count is unknown', () => {
    renderFooter({ hasSearch: false, hasFilters: true })
    expect(screen.getByText('3 matching')).toBeVisible()
  })
})
