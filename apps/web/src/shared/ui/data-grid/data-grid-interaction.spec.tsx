import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { coarsePointerQuery } from '@/hooks/use-coarse-pointer'
import { DataGrid } from './data-grid'
import { DataGridEmptyContext } from './data-grid-empty-state'
import type { DataGridColumnDef } from './data-grid-features'

type TestRow = { id: string; name: string; state: string }

const rows: TestRow[] = [
  { id: 'a', name: 'Alpha', state: 'exited' },
  { id: 'b', name: 'Bravo', state: 'running' },
  { id: 'c', name: 'Charlie', state: 'exited' }
]

const columns: DataGridColumnDef<TestRow>[] = [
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
      selection={{ selectedIds, onSelectedIdsChange: setSelectedIds }}
      rowContextMenu={row => <ContextMenuItem onSelect={() => onSelect(row.original.id)}>Restart</ContextMenuItem>}
    />
  )
}

const dataRows = () => screen.getAllByRole('row').filter(row => row.hasAttribute('data-grid-row-index'))

const useTouch = (coarse: boolean) => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: coarse && query === coarsePointerQuery,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }))
}

afterEach(() => vi.unstubAllGlobals())

describe('a row that offers nothing', () => {
  const show = () =>
    render(
      <DataGrid
        columns={columns}
        data={rows}
        getRowId={row => row.id}
        rowContextMenu={({ original }) =>
          original.state === 'running' ? <ContextMenuItem>Restart</ContextMenuItem> : null
        }
      />
    )

  it.each([false, true])('has no menu and no button for one (touch %s)', coarse => {
    useTouch(coarse)
    show()
    const [first, second] = dataRows()
    expect(within(first).queryByRole('button', { name: 'Open row actions' })).toBeNull()
    fireEvent.contextMenu(first)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(within(second).getByRole('button', { name: 'Open row actions' }))
    expect(screen.getByText('Restart')).toBeInTheDocument()
  })
})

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

  it('counts each group and skips group headings when moving between rows', () => {
    render(<Grid grouped />)
    const headers = screen.getAllByRole('rowheader')
    expect(headers.map(cell => cell.textContent)).toEqual(['Exited2', 'Running1'])
    const [, charlie, bravo] = dataRows()
    expect(charlie).toHaveTextContent('Charlie')
    charlie.focus()
    fireEvent.keyDown(charlie, { key: 'ArrowDown' })
    expect(bravo).toHaveFocus()
  })

  it('clears the selection on the first Escape and the search on the next', () => {
    const clearSearch = vi.fn()
    render(
      <DataGridEmptyContext.Provider value={{ hasSearch: true, hasFilters: false, disabled: false, clearSearch }}>
        <Grid initial={new Set(['a'])} />
      </DataGridEmptyContext.Provider>
    )
    const [alpha] = dataRows()
    alpha.focus()
    fireEvent.keyDown(alpha, { key: 'Escape' })
    expect(within(alpha).getByRole('checkbox')).not.toBeChecked()
    expect(clearSearch).not.toHaveBeenCalled()
    fireEvent.keyDown(alpha, { key: 'Escape' })
    expect(clearSearch).toHaveBeenCalledOnce()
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

  it('starts selecting with Select, takes every row from the header checkbox and ends with Done', () => {
    useTouch(true)
    render(<Grid />)
    expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Select' }))

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select current page' }))
    expect(
      screen.getAllByRole('checkbox', { name: 'Select row' }).every(box => box.getAttribute('aria-checked') === 'true')
    ).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(
      screen.getAllByRole('checkbox', { name: 'Select row' }).some(box => box.getAttribute('aria-checked') === 'true')
    ).toBe(false)
    expect(screen.getByRole('button', { name: 'Select' })).toBeVisible()
  })

  it('selects a row with a tap anywhere on it while selecting, also on its link', () => {
    useTouch(true)
    render(<Grid />)
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))

    const link = screen.getByRole('link', { name: 'Bravo' })
    // `fireEvent` answers false when something kept the browser from following the link.
    expect(fireEvent.click(link)).toBe(false)
    expect(within(dataRows()[1]).getByRole('checkbox')).toBeChecked()
    fireEvent.click(link)
    expect(within(dataRows()[1]).getByRole('checkbox')).not.toBeChecked()
  })

  it('leaves the mouse layout without the touch bar', () => {
    useTouch(false)
    render(<Grid />)
    expect(screen.queryByRole('button', { name: 'Select' })).not.toBeInTheDocument()
  })
})
