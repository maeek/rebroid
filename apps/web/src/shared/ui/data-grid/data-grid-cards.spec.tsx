import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GridViewsProvider } from '@/shared/model/settings/grid-views-context'
import { adjacentCard } from './adjacent-card'
import { DataGrid, type DataGridProps } from './data-grid'
import { DataGridWorkspace } from './data-grid-workspace'
import type { DataGridColumnDef } from './data-grid-features'
import type { CardList } from '@/shared/model/settings/grid-view-preference'

/* eslint-disable testing-library/no-node-access -- The panel, the title of a card and the state of a row have no query. */

type Item = { id: string; name: string }

const columns: DataGridColumnDef<Item>[] = [
  { id: 'name', accessorKey: 'name', header: 'Name', meta: { compactSlot: 'title' } },
  { id: 'id', accessorKey: 'id', header: 'ID' }
]

const Grid = ({
  cards = true,
  initial = [],
  ...grid
}: { cards?: boolean; initial?: CardList[] } & Partial<DataGridProps<Item>>) => (
  <GridViewsProvider initial={initial}>
    <DataGridWorkspace
      cards={cards ? 'containers' : undefined}
      search={{ value: '', placeholder: 'Search', scope: 'containers', onChange: vi.fn(), onSubmit: vi.fn() }}
    >
      <DataGrid
        columns={columns}
        data={[
          { id: 'a', name: 'web' },
          { id: 'b', name: 'db' }
        ]}
        getRowId={item => item.id}
        {...grid}
      />
    </DataGridWorkspace>
  </GridViewsProvider>
)

const gridWidth = (width: number) =>
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, 600))

beforeEach(() => void gridWidth(1000))
afterEach(() => {
  vi.restoreAllMocks()
  document.cookie = 'rebroid-cards-containers=; Path=/; Max-Age=0'
})

it('shows what a card cuts off before the arrow keys leave it', () => {
  render(<Grid initial={['containers']} />)
  const [first, second] = ['web', 'db'].map(name => screen.getByRole('row', { name: new RegExp(name) }))
  const value = within(first).getByText('a')
  vi.spyOn(value, 'scrollWidth', 'get').mockReturnValue(100)
  first.focus()
  fireEvent.keyDown(first, { key: 'ArrowRight' })
  expect(value).toHaveFocus()
  fireEvent.keyDown(value, { key: 'ArrowRight' })
  expect(second).toHaveFocus()
})

describe('adjacentCard', () => {
  const card = (left: number, top: number) => {
    const element = document.createElement('div')
    element.getBoundingClientRect = () => ({ left, top }) as DOMRect
    return element
  }
  const cards = [card(0, 0), card(100, 0), card(200, 0), card(0, 50), card(100, 50), card(0, 90)]

  it('goes to the card straight below or above, or the closest one of a shorter row', () => {
    expect(adjacentCard(cards, cards[1], 1)).toBe(cards[4])
    expect(adjacentCard(cards, cards[2], 1)).toBe(cards[4])
    expect(adjacentCard(cards, cards[5], -1)).toBe(cards[3])
  })
})
