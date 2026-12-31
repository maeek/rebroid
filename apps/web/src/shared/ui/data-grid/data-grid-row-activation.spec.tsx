import { fireEvent, render, screen } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { describe, expect, it, vi } from 'vitest'
import { DataGrid } from './data-grid'
import type { DataGridColumnDef } from './data-grid-features'

type TestRow = {
  id: string
  name: string
}

const rows: TestRow[] = [{ id: 'alpha', name: 'Alpha' }]

describe('DataGrid row activation', () => {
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
