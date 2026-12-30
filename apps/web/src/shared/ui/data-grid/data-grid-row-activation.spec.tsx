import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { describe, expect, it, vi } from 'vitest'
import { Button } from '@/components/ui/button'
import { DataGrid } from './data-grid'
import type { DataGridColumnDef } from './data-grid-features'

type TestRow = {
  id: string
  name: string
}

const rows: TestRow[] = [{ id: 'alpha', name: 'Alpha' }]

const columns: DataGridColumnDef<TestRow>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => <span>{row.original.name}</span>
  },
  {
    id: 'actions',
    header: '',
    cell: () => <Button type='button'>Nested action</Button>
  }
]

describe('DataGrid row activation', () => {
  it.each(['Select row', 'Select current page'])('preserves focus when toggling %s', name => {
    const SelectableGrid = () => {
      const [selectedIds, setSelectedIds] = useState(new Set<string>())
      return (
        <DataGrid
          columns={columns}
          data={rows}
          totalItems={1}
          pageIndex={0}
          pageSize={20}
          getRowId={row => row.id}
          selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
        />
      )
    }
    render(<SelectableGrid />)
    const checkbox = screen.getByRole('checkbox', { name })
    checkbox.focus()
    fireEvent.click(checkbox)
    expect(checkbox).toHaveFocus()
    expect(checkbox).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Select row' })).toBeChecked()
  })

  it('preserves row-action focus when selection and menu callbacks update', () => {
    const grid = (selectedIds: Set<string>) => (
      <DataGrid
        columns={columns}
        data={rows}
        totalItems={1}
        pageIndex={0}
        pageSize={20}
        getRowId={row => row.id}
        selection={{ selectedIds, onSelectedIdsChange: () => {} }}
        rowContextMenu={() => <span>Actions</span>}
      />
    )
    const { rerender } = render(grid(new Set()))
    const trigger = screen.getByRole('button', { name: 'Open row actions' })
    trigger.focus()
    rerender(grid(new Set(['alpha'])))
    expect(trigger).toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('activates rows with pointer, Enter, and Space', () => {
    const onActivate = vi.fn()
    render(
      <DataGrid
        columns={columns}
        data={rows}
        totalItems={1}
        pageIndex={0}
        pageSize={20}
        getRowId={row => row.id}
        rowActivation={{
          getLabel: row => `Open ${row.name}`,
          onActivate
        }}
      />
    )

    const row = screen.getByRole('row', { name: 'Open Alpha' })
    expect(row).toHaveAttribute('tabindex', '0')

    fireEvent.click(screen.getByText('Alpha'))
    fireEvent.keyDown(row, { key: 'Enter' })
    fireEvent.keyDown(row, { key: ' ' })

    expect(onActivate).toHaveBeenCalledTimes(3)
    expect(onActivate).toHaveBeenLastCalledWith(rows[0])
  })

  it('stays in the list for a click with a key for a new tab', () => {
    const onActivate = vi.fn()
    render(
      <DataGrid
        columns={columns}
        data={rows}
        totalItems={1}
        pageIndex={0}
        pageSize={20}
        getRowId={row => row.id}
        rowActivation={{ getLabel: row => `Open ${row.name}`, onActivate }}
      />
    )
    fireEvent.click(screen.getByText('Alpha'), { ctrlKey: true })
    fireEvent.click(screen.getByText('Alpha'), { metaKey: true })
    expect(onActivate).not.toHaveBeenCalled()
  })

  it('does not activate the row from nested controls', () => {
    const onActivate = vi.fn()
    render(
      <DataGrid
        columns={columns}
        data={rows}
        totalItems={1}
        pageIndex={0}
        pageSize={20}
        getRowId={row => row.id}
        rowActivation={{
          getLabel: row => `Open ${row.name}`,
          onActivate
        }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Nested action' }))

    expect(onActivate).not.toHaveBeenCalled()
  })
  it('stays on the page for a click in a dialog or list that a row opened', () => {
    const openLink = vi.fn((event: MouseEvent) => event.preventDefault())
    const withDialog: DataGridColumnDef<TestRow>[] = [
      {
        accessorKey: 'name',
        header: 'Name',
        meta: { compactSlot: 'title' },
        cell: ({ row }) => (
          <a
            href='/alpha'
            ref={link => link?.addEventListener('click', openLink)}
          >
            {row.original.name}
          </a>
        )
      },
      { id: 'kind', header: 'Kind', cell: () => <span>Phone</span> },
      { id: 'actions', header: '', cell: () => createPortal(<p>Machine of the listener</p>, document.body) }
    ]
    render(
      <DataGrid
        columns={withDialog}
        data={rows}
        getRowId={row => row.id}
      />
    )
    fireEvent.click(screen.getByText('Machine of the listener'))
    expect(openLink).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Phone'))
    expect(openLink).toHaveBeenCalledOnce()
  })
})
