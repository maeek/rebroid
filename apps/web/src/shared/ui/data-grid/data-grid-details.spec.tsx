import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { openAddress } from '@/shared/testing/address-search-params'
import { DataGrid } from './data-grid'
import { useGridDetails } from './use-grid-details'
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
})
