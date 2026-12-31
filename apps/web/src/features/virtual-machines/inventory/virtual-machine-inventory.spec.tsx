import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { actionOk } from '@/shared/actions/action-result'
import { readFilters } from '@/shared/model/machines/machine-inventory'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { DeviceGallery } from '@/shared/ui/app-icon/device-gallery'
import { useVirtualMachineInventory } from './use-virtual-machine-inventory'
import { inventoryPreviewVirtualMachineInventory } from './virtual-machine-inventory-preview-data'
import type { InventorySelection } from '@/shared/model/machines/machine-inventory'

const machineActions = vi.hoisted(() => ({ start: vi.fn(), forceOff: vi.fn() }))
vi.mock('@/lib/http/force-off-virtual-machine', () => ({ forceOffVirtualMachine: machineActions.forceOff }))
vi.mock('@/server/orchestrator/virtual-machines/actions/machine-actions', () => ({
  startVirtualMachineAction: machineActions.start,
  startVirtualMachinesAction: vi.fn(),
  resumeVirtualMachineAction: vi.fn(),
  shutdownVirtualMachineAction: vi.fn(),
  shutdownVirtualMachinesAction: vi.fn(),
  pauseVirtualMachineAction: vi.fn(),
  rebootVirtualMachineAction: vi.fn(),
  resetVirtualMachineAction: vi.fn(),
  setVirtualMachineAutostartAction: vi.fn(),
  updateVirtualMachineDetailsAction: vi.fn(),
  setUpVirtualMachineConsoleAction: vi.fn(),
  takeVirtualMachineClipboardAction: vi.fn(),
  setVirtualMachineKeyboardLayoutAction: vi.fn()
}))

const nothingSelected: InventorySelection = {
  active: false,
  ids: new Set(),
  toggle: vi.fn(),
  start: vi.fn(),
  end: vi.fn()
}

type Inventory = Parameters<typeof useVirtualMachineInventory>[0]['inventory']

/** The virtual machines the way the Machines page's gallery draws them. */
function Gallery({ query, inventory }: { query: string; inventory: Inventory }) {
  const kind = useVirtualMachineInventory({
    inventory,
    filters: readFilters(new URLSearchParams(query)),
    userId: 'preview-owner',
    showOwner: true,
    selection: nothingSelected
  })
  return (
    <>
      {kind.notices}
      <DeviceGallery
        label='Machines'
        items={kind.rows.map(machine => ({
          key: machine.id,
          ratio: kind.ratio(machine, undefined),
          node: kind.tile(machine, undefined)
        }))}
      />
      {kind.dialogs}
    </>
  )
}
const gallery = ({
  query = '',
  inventory = inventoryPreviewVirtualMachineInventory()
}: { query?: string; inventory?: Inventory } = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
      <TooltipProvider>
        <Gallery
          query={query}
          inventory={inventory}
        />
      </TooltipProvider>
    </QueryClientProvider>
  )

const machineResponse = (state: string) => ({
  host: { hostId: 'local', name: 'local', kind: 'local', state: 'connected', available: true, stale: false },
  machine: { state }
})

beforeEach(() => vi.clearAllMocks())

it('says a stale host is unreachable, mutes its states and offers no actions on its machines', () => {
  gallery()
  expect(screen.getByText(/^Agent lab-2 is unreachable\. States are from \d\d:\d\d\.$/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Open Lab desktop' })).toHaveAccessibleDescription('Running · Stale')
  expect(screen.queryByRole('button', { name: 'Shut down — Lab desktop' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Shut down — Build server' })).toBeInTheDocument()
})

it.each([
  ['source=vm', ['Build server', 'Windows 11 test', 'staging-db', 'paused-lab', 'Lab desktop', 'guest-kiosk']],
  ['source=vm&host=lab-2', ['Lab desktop']],
  ['tag=ci', ['Build server', 'staging-db']],
  ['source=vm&status=paused', ['paused-lab']],
  ['source=vm&status=error', ['staging-db']],
  ['source=vm&owner=others', ['guest-kiosk']],
  ['q=ci-runner-01', ['Build server']],
  ['q=nightly', ['Build server']],
  ['q=windows', ['Windows 11 test']],
  ['q=alex', ['guest-kiosk']]
])('filters virtual machines by %s', (query, names) => {
  gallery({ query })
  const shown = screen
    .queryAllByRole('link', { name: /^Open / })
    .map(link => link.getAttribute('aria-label')?.replace(/^Open /, ''))
  expect(shown.toSorted()).toEqual(names.toSorted())
})

it('starts a stopped machine from its quick action', () => {
  machineActions.start.mockResolvedValue(actionOk(machineResponse('running')))
  gallery()
  fireEvent.click(screen.getByRole('button', { name: 'Start — Windows 11 test' }))
  expect(machineActions.start).toHaveBeenCalledWith({
    hostId: 'local',
    uuid: expect.stringMatching(/-000000000002$/)
  })
})

it('asks before forcing a machine off and runs it once confirmed', async () => {
  machineActions.forceOff.mockResolvedValue(actionOk(machineResponse('shutoff')))
  gallery()
  fireEvent.contextMenu(screen.getByRole('link', { name: 'Open Build server' }))
  const menu = await screen.findByRole('menu', { name: 'Actions for Build server' })
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Force off' }))
  expect(machineActions.forceOff).not.toHaveBeenCalled()
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Force off Build server?')).toBeVisible()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Force off' }))
  await waitFor(() => expect(machineActions.forceOff).toHaveBeenCalledWith('local', expect.any(String)))
})

it('lists the menu actions the account is allowed', async () => {
  gallery({
    inventory: {
      ...inventoryPreviewVirtualMachineInventory(),
      abilities: virtualMachineAbilities({ 'virtual-machines:view': true, 'virtual-machines:start': true }, false)
    }
  })
  expect(screen.queryByRole('button', { name: 'Shut down — Build server' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Start — Windows 11 test' })).toBeInTheDocument()
  fireEvent.contextMenu(screen.getByRole('link', { name: 'Open Build server' }))
  const menu = await screen.findByRole('menu', { name: 'Actions for Build server' })
  expect(within(menu).queryByRole('menuitem', { name: 'Shut down' })).toBeNull()
  expect(within(menu).queryByRole('menuitem', { name: 'Force off' })).toBeNull()
  expect(within(menu).getByRole('menuitem', { name: 'Open' })).toBeVisible()
})

it('says what each is, and on which host only when there are several', () => {
  const several = inventoryPreviewVirtualMachineInventory()
  if (several.status !== 'ready') throw new Error('The preview has machines.')
  const { list } = several
  const { unmount } = gallery({ inventory: several })
  expect(screen.getByText('Virtual machine · lab-2')).toBeInTheDocument()
  unmount()

  const [host] = list.hosts
  const machines = list.machines.filter(({ hostId }) => hostId === host.hostId)
  gallery({ inventory: { ...several, list: { ...list, hosts: [host], machines } } })
  expect(screen.getAllByText('Virtual machine')).toHaveLength(screen.getAllByRole('link', { name: /^Open / }).length)
  expect(screen.queryByText(/^Virtual machine · /)).toBeNull()
})
