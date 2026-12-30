import { useState, type ReactElement } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ListPageProvider } from '@/shared/ui/page/list-page-context'
import { WorkspaceSearchContext, type RegisteredScope } from '@/shared/ui/workspace-search/search-context'
import { renderWithLocale } from '@/test/i18n'
import { DataGrid } from './data-grid'
import { DataGridEmptyState } from './data-grid-empty-state'
import { DataGridSelectionSlot } from './data-grid-selection-bar'
import { DataGridWorkspace } from './data-grid-workspace'

const registeredScope = (
  renderer: (ui: ReactElement) => unknown,
  search: Parameters<typeof DataGridWorkspace>[0]['search']
) => {
  let scope: RegisteredScope | undefined
  renderer(
    <WorkspaceSearchContext.Provider
      value={{
        register: entry => {
          scope = entry
          return () => undefined
        },
        open: vi.fn(),
        gridReaders: new Map()
      }}
    >
      <DataGridWorkspace search={search}>
        <div>Grid content</div>
      </DataGridWorkspace>
    </WorkspaceSearchContext.Provider>
  )
  return scope!.read()
}

const searchContext = () => ({ register: () => () => undefined, open: vi.fn(), gridReaders: new Map() })
const resourceSearch = {
  value: '',
  scope: 'resources' as const,
  placeholder: 'Search',
  onChange: () => undefined,
  onSubmit: () => undefined
}

describe('the row of controls above a list', () => {
  it('starts with what the list shows and ends with what can be done with it', () => {
    render(
      <DataGridWorkspace
        search={resourceSearch}
        scope={<button type='button'>All resources</button>}
        actions={<button type='button'>Export</button>}
        refresh={<button type='button'>Refresh</button>}
      >
        <div>Grid content</div>
      </DataGridWorkspace>
    )
    expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual([
      'All resources',
      'Filters',
      'Export',
      'Refresh'
    ])
  })

  it('has the search and the refresh of a page about the list', () => {
    const context = searchContext()
    render(
      <WorkspaceSearchContext value={context}>
        <ListPageProvider refresh={<button type='button'>Refresh</button>}>
          <DataGridWorkspace search={resourceSearch}>
            <div>Grid content</div>
          </DataGridWorkspace>
        </ListPageProvider>
      </WorkspaceSearchContext>
    )
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Search workspace' }))
    expect(context.open).toHaveBeenCalledOnce()
  })

  it('leaves the search to the header on a page about something else', () => {
    render(
      <WorkspaceSearchContext value={searchContext()}>
        <DataGridWorkspace search={resourceSearch}>
          <div>Grid content</div>
        </DataGridWorkspace>
      </WorkspaceSearchContext>
    )
    expect(screen.queryByRole('button', { name: 'Search workspace' })).toBeNull()
  })

  it('keeps the controls of the page out of a list inside the list', () => {
    render(
      <WorkspaceSearchContext value={searchContext()}>
        <ListPageProvider refresh={<button type='button'>Refresh</button>}>
          <DataGridWorkspace search={resourceSearch}>
            <DataGridWorkspace search={resourceSearch}>
              <div>Grid content</div>
            </DataGridWorkspace>
          </DataGridWorkspace>
        </ListPageProvider>
      </WorkspaceSearchContext>
    )
    expect(screen.getAllByRole('button', { name: 'Filters' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Refresh' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Search workspace' })).toHaveLength(1)
  })
})

describe('DataGridWorkspace', () => {
  it('gives the filter button a fill of its own while it stands alone', () => {
    render(
      <DataGridWorkspace
        search={{ value: '', scope: 'resources', placeholder: 'Search', onChange: vi.fn(), onSubmit: vi.fn() }}
      >
        <div>Grid content</div>
      </DataGridWorkspace>
    )
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveClass('bg-surface-band')
  })

  it('offers text filtering for a workspace without structured criteria', () => {
    render(
      <DataGridWorkspace
        search={{
          value: '',
          scope: 'resources',
          placeholder: 'Search related rows',
          onChange: () => undefined,
          onSubmit: () => undefined
        }}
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
        search={{
          value: '',
          scope: 'resources',
          placeholder: 'Search rows',
          onChange: () => undefined,
          onSubmit: () => undefined
        }}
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
        search={{
          value: 'typing',
          scope: 'resources',
          applied: appliedSearch,
          placeholder: 'Search rows',
          onChange: () => undefined,
          onSubmit: onSearch
        }}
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
        search={{
          value: '',
          scope: 'resources',
          placeholder: 'Search rows',
          onChange: () => undefined,
          onSubmit: () => undefined
        }}
        filter={{ content: <div>State filter</div>, title: 'Filter rows', onReset: () => undefined }}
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
        search={{
          value: '',
          scope: 'resources',
          placeholder: 'Search rows',
          onChange: () => undefined,
          onSubmit: () => undefined
        }}
        filter={{
          content: <div>State filter</div>,
          active: [{ id: 'state', label: 'State', value: 'running', onRemove }],
          onReset: () => undefined
        }}
        selection={{ count: 2, actions: <button type='button'>Stop selected</button> }}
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

  it('clears the grid selection from the floating bar, which gives the mobile navigation back', () => {
    const SelectableGrid = () => {
      const [selectedIds, setSelectedIds] = useState(new Set(['a']))
      return (
        <DataGridWorkspace
          search={{
            value: '',
            scope: 'resources',
            placeholder: 'Search rows',
            onChange: () => undefined,
            onSubmit: () => undefined
          }}
          selection={{ count: selectedIds.size, actions: <button type='button'>Stop selected</button> }}
        >
          <DataGrid
            columns={[{ accessorKey: 'name', header: 'Name' }]}
            data={[{ id: 'a', name: 'Alpha' }]}
            getRowId={row => row.id}
            selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
          />
        </DataGridWorkspace>
      )
    }
    render(<SelectableGrid />)

    const bar = screen.getByRole('group', { name: 'Selection actions' })
    expect(bar).toHaveAttribute('data-mobile-chrome-takeover')
    fireEvent.click(within(bar).getByRole('button', { name: 'Clear selection' }))
    expect(screen.queryByText('1 selected')).toBeNull()
    expect(bar).not.toHaveAttribute('data-mobile-chrome-takeover')
  })

  it('names its workspace search scope from the declared scope, not the placeholder', () => {
    const search = {
      value: '',
      placeholder: 'Find a phone',
      scope: 'machines',
      onChange: () => undefined,
      onSubmit: () => undefined
    } as const
    expect(registeredScope(render, search)).toMatchObject({ label: 'Machines', category: 'devices' })
  })

  it('names its workspace search scope in the active language', () => {
    const search = {
      value: '',
      placeholder: 'Szukaj',
      scope: 'scheduledTasks',
      onChange: () => undefined,
      onSubmit: () => undefined
    } as const
    const scope = registeredScope(ui => renderWithLocale(ui, 'pl'), search)
    expect(scope.label).toBe('Zaplanowane zadania')
    expect(scope.category).toBeUndefined()
  })
})
