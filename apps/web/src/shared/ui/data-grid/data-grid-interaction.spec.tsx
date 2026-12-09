import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { DataGrid } from './data-grid'
import type { ColumnDef } from '@tanstack/react-table'

type TestRow = { id: string; name: string; state: string }

const rows: TestRow[] = [
  { id: 'a', name: 'Alpha', state: 'exited' },
  { id: 'b', name: 'Bravo', state: 'running' },
  { id: 'c', name: 'Charlie', state: 'exited' }
]

const columns: ColumnDef<TestRow>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    meta: { mobile: 'title' },
    cell: ({ row }) => <a href={`/items/${row.original.id}`}>{row.original.name}</a>
  }
]

const Grid = ({
  onSelect = vi.fn(),
  initial = new Set<string>(),
  grouped = false
}: {
  onSelect?: (id: string) => void
  initial?: Set<string>
  grouped?: boolean
}) => {
  const [selectedIds, setSelectedIds] = useState(initial)
  return (
    <DataGrid
      columns={columns}
      data={rows}
      getRowId={row => row.id}
      getRowGroupLabel={grouped ? row => (row.state === 'running' ? 'Running' : 'Exited') : undefined}
      rowGroupOrder={['Running', 'Exited']}
      selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
      rowContextMenu={row => <ContextMenuItem onSelect={() => onSelect(row.original.id)}>Restart</ContextMenuItem>}
    />
  )
}

const dataRows = () => screen.getAllByRole('row').filter(row => row.hasAttribute('data-grid-row-index'))

const useTouch = (coarse: boolean) => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: coarse && query === '(pointer: coarse)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }))
}

afterEach(() => vi.unstubAllGlobals())

describe('DataGrid keyboard', () => {
  it('moves between rows with arrows and j/k, selects with x and clears with Escape', () => {
    render(<Grid />)
    const [first, second, third] = dataRows()
    first.focus()

    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(second).toHaveFocus()
    fireEvent.keyDown(second, { key: 'j' })
    expect(third).toHaveFocus()
    fireEvent.keyDown(third, { key: 'k' })
    expect(second).toHaveFocus()

    fireEvent.keyDown(second, { key: 'x' })
    expect(within(second).getByRole('checkbox', { name: 'Select row' })).toBeChecked()

    fireEvent.keyDown(second, { key: 'Escape' })
    expect(within(second).getByRole('checkbox', { name: 'Select row' })).not.toBeChecked()
  })

  it('opens the title link with Enter', () => {
    render(<Grid />)
    const [first] = dataRows()
    const link = within(first).getByRole('link', { name: 'Alpha' })
    const click = vi.fn((event: MouseEvent) => event.preventDefault())
    link.addEventListener('click', click)
    first.focus()
    fireEvent.keyDown(first, { key: 'Enter' })
    expect(click).toHaveBeenCalledOnce()
  })

  it('shows groups in the given order and skips their headers', () => {
    render(<Grid grouped />)
    const headers = screen.getAllByRole('rowheader')
    expect(headers.map(cell => cell.textContent)).toEqual(['Running', 'Exited'])
    const [running, exited] = dataRows()
    expect(running).toHaveTextContent('Bravo')
    running.focus()
    fireEvent.keyDown(running, { key: 'ArrowDown' })
    expect(exited).toHaveFocus()
  })
})

describe('DataGrid on touch', () => {
  it('opens row actions in a sheet and closes it after a choice', async () => {
    useTouch(true)
    const onSelect = vi.fn()
    render(<Grid onSelect={onSelect} />)

    fireEvent.click(within(dataRows()[1]).getByRole('button', { name: 'Open row actions' }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('Bravo')).toBeVisible()

    fireEvent.click(within(sheet).getByRole('button', { name: 'Restart' }))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('b')
  })

  it('keeps checkboxes out until Select, then offers Select all and Done', () => {
    useTouch(true)
    render(<Grid />)
    expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Select' }))

    fireEvent.click(screen.getByRole('button', { name: 'Select all' }))
    expect(
      screen.getAllByRole('checkbox', { name: 'Select row' }).every(box => box.getAttribute('aria-checked') === 'true')
    ).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(
      screen.getAllByRole('checkbox', { name: 'Select row' }).some(box => box.getAttribute('aria-checked') === 'true')
    ).toBe(false)
    expect(screen.getByRole('button', { name: 'Select' })).toBeVisible()
  })

  it('leaves the mouse layout without the touch bar', () => {
    useTouch(false)
    render(<Grid />)
    expect(screen.queryByRole('button', { name: 'Select' })).not.toBeInTheDocument()
  })
})
