import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { coarsePointerQuery } from '@/hooks/use-coarse-pointer'
import { DataGrid } from './data-grid'
import { DataGridId, DataGridTags } from './data-grid-cells'
import type { DataGridColumnDef } from './data-grid-features'

type Row = { id: string; name: string; note: string; tags: string[] }

const longName = 'rebroid-workspace-7d0f7b6e-6f0e-4b1f-9f57-0f2d6f0f6c1b'
const longNote = 'linuxserver/vscode and everything that came with it'
const rows: Row[] = [
  { id: 'sha256:0123456789abcdef0123', name: longName, note: longNote, tags: ['alpha', 'beta', 'gamma'] },
  { id: 'short', name: 'web', note: 'nginx', tags: [] }
]

const columns = (linked: boolean): DataGridColumnDef<Row>[] => [
  {
    accessorKey: 'name',
    header: 'Name',
    meta: { mobile: 'title' },
    cell: ({ row: { original } }) =>
      linked ? <a href={`/items/${original.id}`}>{original.name}</a> : <span>{original.name}</span>
  },
  {
    accessorKey: 'note',
    header: 'Note',
    meta: { label: 'Note', mobile: 'subtitle' },
    cell: ({ row }) => row.original.note
  },
  { accessorKey: 'id', header: 'ID', cell: ({ row }) => <DataGridId value={row.original.id} /> },
  {
    id: 'tags',
    header: 'Tags',
    cell: ({ row }) => <DataGridTags items={row.original.tags.map(tag => ({ key: tag, label: tag }))} />
  }
]

const renderGrid = (linked = true) =>
  render(
    <DataGrid
      columns={columns(linked)}
      data={rows}
      getRowId={row => row.id}
    />
  )

/* eslint-disable testing-library/no-node-access -- Focus, the scrolling frame and the measured cell have no query. */
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key })
const viewport = () => screen.getByRole('table').parentElement ?? document.body

beforeEach(() => {
  // jsdom lays nothing out: a text of more than 20 characters does not fit its cell.
  const textLength = (element: Element) => (element.closest('td') ? (element.textContent?.length ?? 0) : 0)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(20)
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function scrollWidth(this: Element) {
    return Math.max(20, textLength(this))
  })
})
/* eslint-enable testing-library/no-node-access */
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('DataGrid tooltips', () => {
  it('shows a value in full only where the cell cuts it off', async () => {
    renderGrid()
    fireEvent.pointerOver(screen.getByText('web'))
    fireEvent.pointerOver(screen.getByText('nginx'))
    await new Promise(resolve => setTimeout(resolve, 400))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    fireEvent.pointerOver(screen.getByText(longNote))
    // The label that the narrow list shows is not part of the value.
    expect((await screen.findByRole('tooltip')).textContent).toBe(longNote)

    fireEvent.pointerLeave(viewport())
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())
  })

  it('shows the full form of a shortened identifier and copies it as before', async () => {
    renderGrid()
    fireEvent.pointerOver(screen.getByText('sha256:01234'))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('sha256:0123456789abcdef0123')
    expect(screen.getAllByRole('button', { name: 'Copy ID' })).toHaveLength(2)
  })

  it('goes through the cut-off values of a row with the arrow keys and closes with Escape', async () => {
    renderGrid()
    const row = screen.getAllByRole('row')[1]
    row.focus()
    press('ArrowRight')
    expect(screen.getByRole('link', { name: longName })).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent(longName)
    press('ArrowRight')
    expect(screen.getByRole('tooltip')).toHaveTextContent(longNote)
    press('Escape')
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())
    press('ArrowLeft')
    press('ArrowLeft')
    expect(row).toHaveFocus()
  })

  it('opens with a tap where the row itself opens nothing', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === coarsePointerQuery,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }))
    const { unmount } = renderGrid()
    fireEvent.click(screen.getByText(longNote))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    unmount()

    renderGrid(false)
    fireEvent.click(screen.getByText(longNote))
    expect(await screen.findByRole('tooltip')).toHaveTextContent(longNote)
  })
})

describe('DataGridTags', () => {
  it('keeps two values in the row and names the rest in the tooltip of a button', async () => {
    renderGrid()
    expect(screen.queryByText('gamma')).not.toBeInTheDocument()
    fireEvent.focus(screen.getByRole('button', { name: '1 more: gamma' }))
    expect(await screen.findByText('gamma')).toBeVisible()
    // A list without values is the shared empty cell, which the narrow list leaves out.
    expect(screen.getByLabelText('No value')).toHaveAttribute('data-compact-empty')
  })
})
