import { fireEvent, render, screen, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GridViewsProvider } from '@/shared/model/settings/grid-views-context'
import { withIntl } from '@/test/intl-provider'
import { adjacentCard } from './adjacent-card'
import { DataGrid } from './data-grid'
import styles from './data-grid-table.module.css'
import { DataGridWorkspace } from './data-grid-workspace'
import type { DataGridColumnDef } from './data-grid-features'
import type { CardList } from '@/shared/model/settings/grid-view-preference'

const IntlProvider = withIntl('en')

type Item = { id: string; name: string }

const columns: DataGridColumnDef<Item>[] = [
  { id: 'name', accessorKey: 'name', header: 'Name', meta: { label: 'Name', compactSlot: 'title' } },
  { id: 'id', accessorKey: 'id', header: 'ID', meta: { label: 'ID' } }
]

const Grid = ({ cards = true, initial = [] }: { cards?: boolean; initial?: CardList[] }) => (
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

describe('cards view', () => {
  it('draws the rows as cards and remembers it for the list', () => {
    render(<Grid />)
    expect(screen.getByRole('table')).not.toHaveClass(styles.cards)
    fireEvent.click(screen.getByRole('radio', { name: 'Cards' }))
    expect(screen.getByRole('table')).toHaveClass(styles.cards)
    expect(document.cookie).toContain('rebroid-cards-containers=true')
    expect(screen.getByRole('cell', { name: 'a' })).toHaveAttribute('data-label', 'ID')
  })

  it('goes back to the table and forgets the cards', () => {
    render(<Grid />)
    fireEvent.click(screen.getByRole('radio', { name: 'Cards' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Table' }))
    expect(screen.getByRole('table')).not.toHaveClass(styles.cards)
    expect(document.cookie).not.toContain('rebroid-cards')
  })

  it('has the cards in what the server sends', () => {
    const sent = (list: CardList) =>
      renderToString(
        <IntlProvider>
          <Grid initial={[list]} />
        </IntlProvider>
      )
    expect(sent('containers')).toContain(styles.cards)
    expect(sent('hosts')).not.toContain(styles.cards)
  })

  it('offers no choice where there is only room for the narrow list', () => {
    gridWidth(600)
    render(<Grid initial={['containers']} />)
    expect(screen.getByRole('table')).not.toHaveClass(styles.cards)
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  })

  it('has no switch on a list that is only a table', () => {
    render(<Grid cards={false} />)
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  })

  it('moves sideways between cards with the arrow keys', () => {
    render(<Grid initial={['containers']} />)
    const [first, second] = ['web', 'db'].map(name => screen.getByRole('row', { name: new RegExp(name) }))
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(second).toHaveFocus()
    fireEvent.keyDown(second, { key: 'ArrowLeft' })
    expect(first).toHaveFocus()
  })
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

  it('stops at the first and the last row', () => {
    expect(adjacentCard(cards, cards[0], -1)).toBeUndefined()
    expect(adjacentCard(cards, cards[5], 1)).toBeUndefined()
  })
})
