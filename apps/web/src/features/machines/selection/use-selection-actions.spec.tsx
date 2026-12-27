import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
const choose = async (name: string) => fireEvent.click(within(await openMenu()).getByRole('menuitem', { name }))

beforeEach(() => {
  vi.mocked(sendBff).mockResolvedValue({ Alpha: 'temporary-lost', Beta: 'persistent-kept' })
})

it('asks once about machines of several kinds and leaves those that failed selected', async () => {
  const answer = Promise.withResolvers<ReadonlySet<string>>()
  const stopDevices = vi.fn(() => answer.promise)
  const stopContainers = worked('Editor')
  render(
    <Page
      kinds={[
        kind(android, { stop: action(android, stopDevices, { asksStopImpact: true }) }),
        kind(containers, { stop: action(containers, stopContainers, { consequence: 'Containers lose files.' }) })
      ]}
    />
  )
  await choose('Select all')
  expect(screen.getByLabelText('Selection')).toHaveTextContent('3 selected')
  await choose('Stop 3 items')
  const dialog = await screen.findByRole('dialog', { name: 'Stop 3 machines?' })
  expect(dialog).toHaveTextContent('Containers lose files.')
  await waitFor(() => expect(dialog).toHaveTextContent('Beta — The persistent profile is kept.'))
  expect(dialog).toHaveTextContent('Editor')
  expect(stopDevices).not.toHaveBeenCalled()

  fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }))
  await waitFor(() => expect(stopContainers).toHaveBeenCalledOnce())
  expect(dialog).toHaveAccessibleName('Stop 3 machines?')
  await act(async () => answer.resolve(new Set(['Alpha'])))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(stopDevices).toHaveBeenCalledOnce()
  expect(screen.getByLabelText('Selection')).toHaveTextContent('1 selected: Beta')
})

it('starts without a question, and ends the selection once it worked for all of them', async () => {
  const start = worked('Alpha', 'Beta')
  render(<Page kinds={[kind(android, { start: action(android, start) }), kind(containers)]} />)
  await choose('Select all')
  // A kind without actions takes no part.
  expect(screen.getByLabelText('Selection')).toHaveTextContent('2 selected: Alpha, Beta')
  await choose('Start 2 items')
  await waitFor(() => expect(screen.getByLabelText('Selection')).toHaveTextContent('none'))
  expect(start).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).toBeNull()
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

it('has nothing to select without a kind that takes part', () => {
  render(<Page kinds={[kind(containers)]} />)
  expect(screen.getByText('nothing to select')).toBeInTheDocument()
})
