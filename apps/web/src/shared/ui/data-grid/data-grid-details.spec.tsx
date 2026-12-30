import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { openAddress } from '@/shared/testing/address-search-params'
import { DataGrid } from './data-grid'
import { useGridDetails, keepOpenDetails } from './use-grid-details'
import type { DataGridRowDetails } from './data-grid-details'
import type { DataGridColumnDef } from './data-grid-features'
import type { Route } from 'next'

vi.mock('next/navigation', async () => ({
  usePathname: () => '/things',
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
}))

type Thing = { id: string; name: string; size: string | null }
const things: Thing[] = [
  { id: 'a', name: 'Alpha', size: '1 GB' },
  { id: 'b', name: 'Beta', size: '2 GB' },
  { id: 'c', name: 'Gamma', size: null }
]
const columns: DataGridColumnDef<Thing>[] = [
  {
    id: 'name',
    accessorFn: thing => thing.name,
    header: 'Name',
    meta: { mobile: 'title' },
    cell: ({ row }) => <a href={`/things/${row.original.id}`}>{row.original.name}</a>
  },
  {
    id: 'size',
    accessorFn: thing => thing.size,
    header: 'Size',
    cell: ({ row }) => row.original.size
  }
]

const List = ({
  data = things,
  ...details
}: { data?: Thing[] } & Partial<Pick<DataGridRowDetails<Thing>, 'getHref' | 'menu'>>) => {
  const state = useGridDetails()
  return (
    <DataGrid
      columns={columns}
      data={data}
      fillPage
      virtualized={{ label: 'Things' }}
      getRowId={thing => thing.id}
      rowDetails={{
        state,
        getLabel: thing => thing.name,
        getHref: thing => `/things/${thing.id}` as Route,
        render: thing => <p>More about {thing.name}</p>,
        ...details
      }}
      rowContextMenu={row => <ContextMenuItem>Remove {row.original.name}</ContextMenuItem>}
    />
  )
}

const panel = () => screen.queryByRole('complementary')
const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) })
const press = (key: string, from: HTMLElement, to = from) => {
  fireEvent.keyDown(from, { key })
  fireEvent.keyUp(to, { key })
}
let roomy = true

beforeEach(() => {
  roomy = true
  openAddress('/things?q=x')
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: roomy && query.includes('80rem'),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  }))
})

describe('the details of a row beside its list', () => {
  it('shows what the columns say, more about the row, its page and its menu', async () => {
    render(<List />)
    fireEvent.click(within(row('Beta')).getByText('2 GB'))

    expect(panel()).toHaveAccessibleName('Details of Beta')
    expect(within(panel()!).getByText('2 GB')).toBeVisible()
    expect(within(panel()!).getByText('More about Beta')).toBeVisible()
    expect(within(panel()!).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/things/b')
    expect(row('Beta')).toHaveAttribute('aria-current', 'true')
    expect(window.location.search).toBe('?q=x&details=b')

    fireEvent.click(within(panel()!).getByRole('button', { name: 'Open row actions' }))
    expect(await screen.findByRole('menuitem', { name: 'Remove Beta' })).toBeVisible()
  })

  it('has no link where rows have no page, and a menu of its own where a list says so', async () => {
    const { rerender } = render(
      <List
        getHref={undefined}
        menu={thing => <ContextMenuItem>Block {thing.name}</ContextMenuItem>}
      />
    )
    fireEvent.click(within(row('Beta')).getByText('2 GB'))
    expect(within(panel()!).queryByRole('link', { name: 'Open full page' })).toBeNull()
    fireEvent.click(within(panel()!).getByRole('button', { name: 'Open row actions' }))
    expect(await screen.findByRole('menuitem', { name: 'Block Beta' })).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: 'Remove Beta' })).toBeNull()

    rerender(<List menu={() => null} />)
    const details = within(screen.getByRole('complementary', { hidden: true }))
    expect(details.queryByRole('button', { name: 'Open row actions', hidden: true })).toBeNull()
  })

  it('opens from the empty part of a row, and follows the arrow keys', async () => {
    render(<List />)
    fireEvent.click(within(row('Alpha')).getByText('1 GB'))
    expect(panel()).toHaveAccessibleName('Details of Alpha')

    const steps = window.history.length
    act(() => row('Alpha').focus())
    press('ArrowDown', row('Alpha'), row('Beta'))
    expect(panel()).toHaveAccessibleName('Details of Beta')
    expect(row('Beta')).toHaveFocus()
    expect(window.history.length).toBe(steps)
  })

  it('closes with Escape and with Back, and gives the focus back to the row', async () => {
    render(<List />)
    act(() => row('Beta').focus())
    press('Enter', row('Beta'))
    expect(panel()).toHaveFocus()

    press('Escape', panel()!)
    await waitFor(() => expect(panel()).toBeNull())
    expect(row('Beta')).toHaveFocus()
    expect(window.location.search).toBe('?q=x')

    fireEvent.click(within(row('Alpha')).getByText('1 GB'))
    act(() => window.history.back())
    await waitFor(() => expect(panel()).toBeNull())
  })

  it('leaves a click on the name to its link, which opens the page', async () => {
    render(<List />)
    // The page would go to the link, which this document cannot.
    const followed = vi.fn((event: Event) => event.preventDefault())
    window.addEventListener('click', followed)
    fireEvent.click(within(row('Beta')).getByRole('link'))
    fireEvent.click(within(row('Beta')).getByRole('link'), { ctrlKey: true })
    expect(followed).toHaveBeenCalledTimes(2)
    expect(panel()).toBeNull()

    window.removeEventListener('click', followed)
  })

  it('opens the page of the row where there is no room for a panel', () => {
    roomy = false
    window.history.replaceState(null, '', '/things?details=b')
    render(<List />)
    expect(panel()).toBeNull()
    const followed = vi.fn((event: Event) => event.preventDefault())
    window.addEventListener('click', followed, { once: true })
    fireEvent.click(within(row('Beta')).getByRole('link'))
    expect(followed).toHaveBeenCalledOnce()
  })

  it('opens the row that the address names, and goes with it', () => {
    window.history.replaceState(null, '', '/things?details=c')
    const { rerender } = render(<List />)
    expect(panel()).toHaveAccessibleName('Details of Gamma')
    rerender(<List data={things.slice(0, 2)} />)
    expect(panel()).toBeNull()
  })

  it('takes the width a person gives it, within limits, and remembers it', () => {
    vi.stubGlobal('innerWidth', 1400)
    window.history.replaceState(null, '', '/things?details=a')
    const { unmount } = render(<List />)
    const width = () => document.documentElement.style.getPropertyValue('--grid-details-chosen-width')
    const edge = screen.getByRole('separator', { name: 'Resize details' })
    expect(width()).toBe('')

    fireEvent.keyDown(edge, { key: 'End' })
    expect(width()).toBe('700px')
    fireEvent.keyDown(edge, { key: 'Home' })
    expect(width()).toBe('288px')

    unmount()
    expect(width()).toBe('')
    render(<List />)
    expect(width()).toBe('288px')
    fireEvent.doubleClick(screen.getByRole('separator', { name: 'Resize details' }))
    expect(width()).toBe('')
  })

  it('stays open when the list is searched or ordered', () => {
    window.history.replaceState(null, '', '/things?details=local%2Fc')
    expect(keepOpenDetails('/things')).toBe('/things?details=local%2Fc')
    expect(keepOpenDetails('/things?sort=name')).toBe('/things?sort=name&details=local%2Fc')
  })
})
