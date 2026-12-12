import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { DataGrid } from './data-grid'
import type { DataGridColumnDef, DataGridRow } from './data-grid-features'

type Item = { id: string; name: string }

const items: Item[] = Array.from({ length: 20 }, (_, index) => ({ id: `row-${index}`, name: `Item ${index}` }))
const renders = new Map<string, number>()

const NameCell = ({ item }: { item: Item }) => {
  renders.set(item.id, (renders.get(item.id) ?? 0) + 1)
  return <span>{item.name}</span>
}

const columns: DataGridColumnDef<Item>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    meta: { compactSlot: 'title' },
    cell: ({ row }) => <NameCell item={row.original} />
  }
]
const getRowId = (item: Item) => item.id
const rowMenu = (row: DataGridRow<Item>) => <ContextMenuItem>Open {row.original.name}</ContextMenuItem>

// The app compiles callers with the React Compiler, which keeps these props stable; the test does it by hand.
const Grid = () => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  return (
    <DataGrid
      columns={columns}
      data={items}
      getRowId={getRowId}
      rowContextMenu={rowMenu}
      selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
    />
  )
}

describe('DataGrid render budget', () => {
  it('redraws only the row whose selection changed', () => {
    render(<Grid />)
    renders.clear()

    const row = screen.getAllByRole('row').find(candidate => within(candidate).queryByText('Item 3'))
    if (!row) throw new Error('Row not found')
    fireEvent.click(within(row).getByRole('checkbox'))

    expect(within(row).getByRole('checkbox')).toBeChecked()
    expect([...renders.keys()]).toEqual(['row-3'])
  })

  it('redraws only the row whose data changed when the list refreshes', () => {
    const { rerender } = render(
      <DataGrid
        columns={columns}
        data={items}
        getRowId={getRowId}
      />
    )
    renders.clear()

    // A refresh returns a new list; TanStack Query keeps the unchanged rows as the same objects.
    const refreshed = items.map(item => (item.id === 'row-5' ? { ...item, name: 'Item 5 renamed' } : item))
    rerender(
      <DataGrid
        columns={columns}
        data={refreshed}
        getRowId={getRowId}
      />
    )

    expect(screen.getByText('Item 5 renamed')).toBeInTheDocument()
    expect([...renders.keys()]).toEqual(['row-5'])
  })
})
