import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DataGridEmptyState } from './data-grid-empty-state'
import { DataGridSelectionSlot } from './data-grid-selection-bar'
import { DataGridWorkspace } from './data-grid-workspace'

describe('DataGridWorkspace', () => {
  it('offers text filtering for a workspace without structured criteria', () => {
    render(
      <DataGridWorkspace
        search=''
        searchPlaceholder='Search related rows'
        onSearchChange={() => undefined}
        onSearch={() => undefined}
      >
        <div>Grid content</div>
      </DataGridWorkspace>
    )

    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.getByText('Grid content')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    expect(within(screen.getByRole('dialog')).getByLabelText('Contains text')).toHaveAttribute('type', 'search')
  })

  it('announces a pending query without replacing rows or moving keyboard focus', () => {
    const workspace = (updating: boolean, row: string) => (
      <DataGridWorkspace
        search=''
        searchPlaceholder='Search rows'
        onSearchChange={() => undefined}
        onSearch={() => undefined}
        updating={updating}
      >
        <button type='button'>{row}</button>
      </DataGridWorkspace>
    )
    const { rerender } = render(workspace(false, 'Previous row'))
    const filters = screen.getByRole('button', { name: 'Filters' })
    filters.focus()
    rerender(workspace(true, 'Previous row'))
    expect(screen.getByRole('status')).toHaveTextContent('Updating results…')
    expect(screen.getByRole('button', { name: 'Previous row' })).toBeEnabled()
    expect(filters).toHaveFocus()

    rerender(workspace(false, 'Updated row'))
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('button', { name: 'Updated row' })).toBeVisible()
    expect(filters).toHaveFocus()
  })

  it('describes empty rows using the applied search instead of unsubmitted text', () => {
    const onSearch = vi.fn()
    const renderWorkspace = (appliedSearch: string) => (
      <DataGridWorkspace
        search='typing'
        appliedSearch={appliedSearch}
        searchPlaceholder='Search rows'
        onSearchChange={() => undefined}
        onSearch={onSearch}
      >
        <DataGridEmptyState title='No rows yet' />
      </DataGridWorkspace>
    )
    const { rerender } = render(renderWorkspace(''))
    expect(screen.getByRole('status')).toHaveTextContent('No rows yet')

    rerender(renderWorkspace('typing'))
    expect(screen.getByRole('status')).toHaveTextContent('No matching results')
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Clear search' }))
    expect(onSearch).toHaveBeenLastCalledWith('')
  })

  it('opens filters without replacing the grid and restores focus on dismissal', async () => {
    render(
      <DataGridWorkspace
        search=''
        searchPlaceholder='Search rows'
        onSearchChange={() => undefined}
        onSearch={() => undefined}
        filters={<div>State filter</div>}
        filterTitle='Filter rows'
        onResetFilters={() => undefined}
      >
        <div>Grid content</div>
      </DataGridWorkspace>
    )

    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))

    expect(screen.getByRole('dialog', { name: 'Filter rows' })).toBeVisible()
    expect(screen.getByText('State filter')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Filters' })).toHaveFocus())
  })

  it('removes active filters and shows contextual bulk actions', () => {
    const onRemove = vi.fn()
    render(
      <DataGridWorkspace
        search=''
        searchPlaceholder='Search rows'
        onSearchChange={() => undefined}
        onSearch={() => undefined}
        filters={<div>State filter</div>}
        activeFilters={[{ id: 'state', label: 'State', value: 'running', onRemove }]}
        onResetFilters={() => undefined}
        selectedCount={2}
        bulkActions={<button type='button'>Stop selected</button>}
      >
        <DataGridSelectionSlot />
        <div>Grid content</div>
      </DataGridWorkspace>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove State filter' }))
    expect(onRemove).toHaveBeenCalledOnce()
    expect(screen.getByText('2 selected')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Stop selected' })).toBeTruthy()
  })
})
