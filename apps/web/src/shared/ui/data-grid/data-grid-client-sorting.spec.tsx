import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DataGrid } from './data-grid'
import type { DataGridColumnDef } from './data-grid-features'

type TestRow = { id: string; name: string; size: number; created: Date }

const rows: TestRow[] = [
  { id: 'b', name: 'runtime-10', size: 2, created: new Date('2026-03-01') },
  { id: 'a', name: 'runtime-9', size: 30, created: new Date('2026-01-01') },
  { id: 'c', name: 'runtime-100', size: 1, created: new Date('2026-02-01') }
]

const columns: DataGridColumnDef<TestRow>[] = [
  { accessorKey: 'name', header: 'Name', cell: ({ row }) => row.original.name },
  { accessorKey: 'size', header: 'Size', cell: ({ row }) => String(row.original.size) },
  { accessorKey: 'created', header: 'Created', cell: ({ row }) => row.original.created.toISOString().slice(0, 10) }
]

const firstColumn = () =>
  screen
    .getAllByRole('row')
    .filter(row => row.hasAttribute('data-grid-row-index'))
    .map(row => within(row).getAllByRole('cell')[0]?.textContent)

describe('DataGrid client-side sorting', () => {
  it('sorts strings with embedded numbers naturally', () => {
    render(
      <DataGrid
        columns={columns}
        data={rows}
        getRowId={row => row.id}
        sorting={[{ id: 'name', desc: false }]}
      />
    )

    expect(firstColumn()).toEqual(['runtime-9', 'runtime-10', 'runtime-100'])
  })

  it('orders text without regard to case or accents, with empty values first', () => {
    const texts = ['żaba', 'Zebra', 'łoś', '', 'lampa', 'Miś']
    render(
      <DataGrid
        columns={[{ accessorKey: 'name', header: 'Name' }]}
        data={texts.map(name => ({ id: name, name }))}
        getRowId={row => row.id}
        sorting={[{ id: 'name', desc: false }]}
      />
    )

    expect(firstColumn()).toEqual(texts.toSorted(new Intl.Collator(undefined, { sensitivity: 'base' }).compare))
  })

  it('sorts numbers and dates by value and toggles from the header', () => {
    const { unmount } = render(
      <DataGrid
        columns={columns}
        data={rows}
        getRowId={row => row.id}
        sorting={[{ id: 'size', desc: false }]}
      />
    )
    expect(firstColumn()).toEqual(['runtime-100', 'runtime-10', 'runtime-9'])

    fireEvent.click(screen.getByRole('button', { name: 'Size' }))
    expect(firstColumn()).toEqual(['runtime-9', 'runtime-10', 'runtime-100'])
    unmount()

    render(
      <DataGrid
        columns={columns}
        data={rows}
        getRowId={row => row.id}
        sorting={[{ id: 'created', desc: false }]}
      />
    )
    expect(firstColumn()).toEqual(['runtime-9', 'runtime-100', 'runtime-10'])
  })
})
