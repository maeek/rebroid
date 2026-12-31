import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { useInventorySelection } from './use-inventory-selection'
import { useSelectionActions } from './use-selection-actions'
import type {
  BulkMachineAction,
  InventoryDevice,
  InventoryKind,
  MachineSelectionPart
} from '@/shared/model/machines/machine-inventory'

vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))

const machine = (kind: InventoryDevice['kind'], name: string): InventoryDevice => ({
  kind,
  id: name,
  name,
  ownerUserId: 'me'
})
const android = [machine('managed', 'Alpha'), machine('managed', 'Beta')]
const containers = [machine('container', 'Editor')]
const worked = (...ids: string[]) => vi.fn(async (): Promise<ReadonlySet<string>> => new Set(ids))
const action = (
  targets: InventoryDevice[],
  run: BulkMachineAction['run'],
  more: Partial<BulkMachineAction> = {}
): BulkMachineAction => ({ targets, run, ...more })
const kind = (rows: InventoryDevice[], actions?: MachineSelectionPart['actions']) =>
  ({ rows, selection: actions && { working: false, actions } }) as unknown as InventoryKind<InventoryDevice>

const Page = ({ kinds }: { kinds: InventoryKind<InventoryDevice>[] }) => {
  const selection = useInventorySelection()
  const { menu, dialog, count, available } = useSelectionActions(kinds, selection)
  return (
    <>
      <output aria-label='Selection'>
        {selection.active ? `${count} selected: ${[...selection.ids].join(', ')}` : 'none'}
      </output>
      <p>{available ? 'can select' : 'nothing to select'}</p>
      {menu}
      {dialog}
    </>
  )
}
const openMenu = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
  return screen.findByRole('menu', { name: 'Machine actions' })
}

beforeEach(() => {
  vi.mocked(sendBff).mockResolvedValue({ Alpha: 'temporary-lost', Beta: 'persistent-kept' })
})

it('shows only what a kind can do, with Delete last and in red', async () => {
  render(
    <Page
      kinds={[
        kind(android, { start: action([], worked()), delete: action(android, worked()) }),
        kind(containers, { shutdown: action(containers, worked()) })
      ]}
    />
  )
  const items = within(await openMenu()).getAllByRole('menuitem')
  expect(items.map(item => item.textContent)).toEqual([
    'Start 0 items',
    'Shut down 1 machine',
    'Select all',
    'Clear selection',
    'Delete 2 items'
  ])
  expect(items[0]).toHaveAttribute('aria-disabled', 'true')
  expect(items[4]).toHaveAttribute('data-variant', 'danger')
})
