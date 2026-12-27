import { useState } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { DataGrid } from './data-grid'
import { DataGridWorkspace } from './data-grid-workspace'
import type { DataGridBulkAction } from './data-grid-bulk-actions'

const rows = ['Alpha', 'Bravo', 'Charlie'].map(name => ({ id: name.toLowerCase(), name }))

const Grid = ({ selected, action }: { selected: string[]; action?: Partial<DataGridBulkAction> }) => {
  const [selectedIds, setSelectedIds] = useState(new Set(selected))
  return (
    <DataGridWorkspace
      search={{ value: '', scope: 'resources', placeholder: 'Search', onChange: vi.fn(), onSubmit: vi.fn() }}
      selection={{
        count: selectedIds.size,
        bulkActions: [
          {
            id: 'remove',
            icon: IconTrash,
            label: 'Remove selected',
            menuLabel: `Remove ${selectedIds.size} rows`,
            tone: 'danger',
            onSelect: vi.fn(),
            ...action
          }
        ]
      }}
    >
      <DataGrid
        columns={[{ accessorKey: 'name', header: 'Name' }]}
        data={rows}
        getRowId={row => row.id}
        selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
        rowContextMenu={() => <ContextMenuItem>Details</ContextMenuItem>}
      />
    </DataGridWorkspace>
  )
}

const openMenu = (name: string) => {
  fireEvent.contextMenu(screen.getByRole('cell', { name }))
  return within(screen.getByRole('menu'))
}

it('offers one declared action in the bar and in the menu of each selected row', () => {
  const onSelect = vi.fn()
  render(
    <Grid
      selected={['alpha', 'bravo']}
      action={{ onSelect }}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Remove selected' }))
  expect(onSelect).toHaveBeenCalledOnce()

  openMenu('Alpha')
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Remove 2 rows', 'Details'])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove 2 rows' }))
  expect(onSelect).toHaveBeenCalledTimes(2)
})

it('keeps bulk actions out of the menu of one selected row and of a row outside the selection', () => {
  const { unmount } = render(<Grid selected={['alpha']} />)
  expect(openMenu('Alpha').getAllByRole('menuitem')).toHaveLength(1)
  unmount()
  const outside = render(<Grid selected={['alpha', 'bravo']} />)
  expect(openMenu('Charlie').getAllByRole('menuitem')).toHaveLength(1)
  outside.unmount()
  render(<Grid selected={['alpha', 'hidden-by-a-filter']} />)
  expect(openMenu('Alpha').getAllByRole('menuitem')).toHaveLength(1)
})

it('disables an action in both places and says why', () => {
  render(
    <Grid
      selected={['alpha', 'bravo']}
      action={{ disabledReason: 'All of them are in use.' }}
    />
  )
  const button = screen.getByRole('button', { name: 'Remove selected' })
  expect(button).toBeDisabled()
  expect(button).toHaveAttribute('title', 'All of them are in use.')
  const item = openMenu('Alpha').getByRole('menuitem', { name: 'Remove 2 rows' })
  expect(item).toHaveAttribute('aria-disabled', 'true')
  expect(item).toHaveAccessibleDescription('All of them are in use.')
})
