// @vitest-environment jsdom
import { useState, type ComponentProps, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { sendBff } from '@/lib/http/bff'
import { actionOk } from '@/shared/actions/action-result'
import { WorkspaceSearchContext, type RegisteredScope } from '@/shared/ui/workspace-search/search-context'
import { withIntl } from '@/test/intl-provider'
import { MachineInventory, type InventoryAccount } from './machine-inventory'
import { MachineInventoryPreview } from './machine-inventory-preview'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'

const navigation = vi.hoisted(() => ({ refresh: vi.fn(), params: new URLSearchParams() }))
const machineActions = vi.hoisted(() => ({
  startMany: vi.fn(),
  shutdownMany: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/machine-actions', () => ({
  startVirtualMachineAction: vi.fn(),
  startVirtualMachinesAction: machineActions.startMany,
  resumeVirtualMachineAction: vi.fn(),
  shutdownVirtualMachineAction: vi.fn(),
  shutdownVirtualMachinesAction: machineActions.shutdownMany,
  pauseVirtualMachineAction: vi.fn(),
  rebootVirtualMachineAction: vi.fn(),
  resetVirtualMachineAction: vi.fn(),
  setVirtualMachineAutostartAction: vi.fn(),
  updateVirtualMachineDetailsAction: vi.fn(),
  setUpVirtualMachineConsoleAction: vi.fn(),
  takeVirtualMachineClipboardAction: vi.fn(),
  setVirtualMachineKeyboardLayoutAction: vi.fn()
}))
const deviceActions = vi.hoisted(() => ({ start: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  requestApplicationStartAction: vi.fn(),
  requestApplicationStopAction: vi.fn(),
  requestApplicationDeletionAction: vi.fn(),
  startApplicationsAction: deviceActions.start,
  stopApplicationsAction: vi.fn(),
  deleteApplicationsAction: vi.fn()
}))
vi.mock('@/server/orchestrator/container-workspaces/actions', () => ({
  startContainerWorkspaceAction: vi.fn(),
  startContainerWorkspacesAction: vi.fn(),
  stopContainerWorkspaceAction: vi.fn(),
  stopContainerWorkspacesAction: vi.fn(),
  deleteContainerWorkspaceAction: vi.fn(),
  deleteContainerWorkspacesAction: vi.fn(),
  resetContainerWorkspaceHomeAction: vi.fn(),
  setContainerWorkspaceColorAction: vi.fn(),
  setContainerWorkspaceIdleLimitAction: vi.fn()
}))
vi.mock('@/server/orchestrator/remote-desktops/actions', () => ({
  updateRemoteDesktopAction: vi.fn(),
  deleteRemoteDesktopAction: vi.fn(),
  deleteRemoteDesktopsAction: vi.fn()
}))
vi.mock('@/lib/http/bff', async original => ({
  ...(await original<typeof import('@/lib/http/bff')>()),
  // What the page was given stays: the lists read themselves again when they mount.
  getBff: vi.fn(() => new Promise(() => {})),
  sendBff: vi.fn()
}))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: navigation.refresh }),
  useSearchParams: () => navigation.params
}))

// Specs in `app` run without the setup of the client specs, which adds the messages and unmounts.
let unmount: (() => void) | undefined
const show = (page: ReactNode) => {
  ;({ unmount } = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
      <TooltipProvider>{page}</TooltipProvider>
    </QueryClientProvider>,
    { wrapper: withIntl('en') }
  ))
}
afterEach(() => unmount?.())

const inventory = (
  partial = false,
  enrollOnly = false,
  onRegister = (_scope: RegisteredScope) => () => {},
  virtualMachines: ComponentProps<typeof MachineInventoryPreview>['virtualMachines'] = 'hidden'
) =>
  show(
    <WorkspaceSearchContext.Provider value={{ register: onRegister, open: vi.fn(), gridReaders: new Map() }}>
      <MachineInventoryPreview
        partial={partial}
        enrollOnly={enrollOnly}
        virtualMachines={virtualMachines}
      />
    </WorkspaceSearchContext.Provider>
  )
beforeEach(() => {
  navigation.params = new URLSearchParams()
  vi.clearAllMocks()
})
it('shows virtual and external devices in one gallery and keeps tile actions in the context menu', async () => {
  navigation.params = new URLSearchParams({ q: 'warehouse scanner' })
  inventory()
  const results = screen.getByRole('region', { name: 'Device results' })
  expect(
    within(results)
      .getAllByRole('heading')
      .map(heading => heading.textContent)
  ).toEqual(['All machines'])
  const tile = within(results).getByRole('link', { name: 'Open Warehouse scanner' })
  expect(tile).toBeVisible()
  expect(within(results).queryByRole('button', { name: 'Actions for Warehouse scanner' })).toBeNull()
  expect(within(results).queryByRole('link', { name: 'Open live screen' })).toBeNull()
  fireEvent.contextMenu(tile)
  expect(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Open live screen' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/viewer\/devices\/[^/]+$/)
  )
  expect(
    within(await screen.findByRole('menu', { name: 'Actions for Warehouse scanner' })).getByRole('menuitem', {
      name: 'Configuration'
    })
  ).toBeVisible()
  fireEvent.keyDown(screen.getByRole('menu', { name: 'Actions for Warehouse scanner' }), { key: 'Escape' })
  expect(within(results).getByRole('list', { name: 'Machines' })).toBeVisible()
  expect(within(results).getAllByText(/^External Android/).length).toBeGreaterThan(0)
  expect(within(results).getByRole('link', { name: 'Open live screen — Warehouse scanner' })).toHaveAttribute(
    'href',
    expect.stringContaining('/machines/external/')
  )
  // Same-named devices keep distinct tile names through their identifier.
  expect(within(results).getByRole('link', { name: /^Open Warehouse scanner \(/ })).toHaveAttribute(
    'href',
    expect.stringContaining('/machines/external/')
  )
  expect(screen.getByRole('link', { name: 'New machine' })).toHaveAttribute('href', '/machines/new')
  expect(screen.queryByRole('radiogroup', { name: 'Kind' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Filter & sort (1)' }))
  expect(within(screen.getByRole('dialog')).getByRole('radiogroup', { name: 'Kind' })).toBeVisible()
})

it('disconnects an external device from its menu and reads the page again', async () => {
  navigation.params = new URLSearchParams({ q: 'warehouse scanner', source: 'external' })
  vi.mocked(sendBff).mockResolvedValue(undefined)
  inventory()
  fireEvent.contextMenu(screen.getByRole('link', { name: 'Open Warehouse scanner' }))
  const menu = await screen.findByRole('menu', { name: 'Actions for Warehouse scanner' })
  expect(within(menu).getByRole('menuitem', { name: 'Connection' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/machines\/external\/[^/]+\/connection$/)
  )
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Disconnect' }))
  await waitFor(() => expect(navigation.refresh).toHaveBeenCalled())
  expect(sendBff).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/api\/bff\/devices\/external\/[^/]+$/), {
    action: 'disconnect'
  })
})

it('previews APK matches across the inventory while retaining source and ownership filters', () => {
  navigation.params = new URLSearchParams({ q: 'unrelated', source: 'managed', owner: 'mine' })
  const register = vi.fn((_scope: RegisteredScope) => () => {})
  inventory(false, true, register)
  const [scope] = register.mock.calls[0]
  const search = scope.read().items!
  const results = search('org.warehouse.stocktake')
  expect(results).toHaveLength(1)
  expect(results[0].title).toBe('Warehouse scanner')
  expect(results[0].detail).toContain('Package · org.warehouse.stocktake')
  expect(results[0].href).toMatch(/^\/machines\/android\/[^/]+$/)
  expect(search('Lab phone')).toEqual([])
  expect(screen.getByRole('heading', { name: 'No matching devices' })).toBeVisible()
})
it('selects only managed targets and keeps external devices outside Stop/Delete operations', async () => {
  navigation.params = new URLSearchParams({ q: 'warehouse scanner' })
  inventory()
  fireEvent.click(screen.getByRole('button', { name: 'Select machines' }))
  const openActions = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    await screen.findByRole('menu', { name: 'Machine actions' })
  }
  await openActions()
  expect(screen.getByRole('menuitem', { name: 'Stop 0 items' })).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('menuitem', { name: 'Delete 0 items' })).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Select all' }))
  expect(screen.getByText('2 selected')).toBeVisible()
  await openActions()
  expect(screen.getByRole('menuitem', { name: 'Stop 1 item' })).not.toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('menuitem', { name: 'Delete 2 items' })).not.toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clear selection' }))
  expect(screen.getByText('0 selected')).toBeVisible()
  // External devices cannot join a bulk action, so they step aside while selecting.
  expect(screen.getByRole('link', { name: /^Open Warehouse scanner \(/ })).toHaveAttribute('tabindex', '-1')
})
it('preserves usable devices on a missing source and offers retry', () => {
  inventory(true)
  expect(screen.getByText('External devices could not be loaded')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Open Warehouse scanner' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(navigation.refresh).toHaveBeenCalled()
})
it('takes an enroll-only operator directly to enrollment and keeps viewing restricted', () => {
  inventory(false, true)
  expect(screen.getByRole('link', { name: 'Connect existing device' })).toHaveAttribute(
    'href',
    '/machines?connect=external'
  )
  expect(screen.queryByRole('link', { name: 'Open live screen — Warehouse scanner' })).toBeNull()
})

it.each([true, false])('offers one recovery action when both sources fail (empty=%s)', empty => {
  show(
    <MachineInventoryPreview
      empty={empty}
      outage
    />
  )
  expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1)
  expect(screen.queryByText('No devices yet')).toBeNull()
  expect(screen.getByText(empty ? 'Device list unavailable' : 'Device list could not be refreshed')).toBeVisible()
  expect(Boolean(screen.queryByRole('region', { name: 'Machines' }))).toBe(!empty)
})

const machineResponse = (state: string) => ({
  host: { hostId: 'local', name: 'local', kind: 'local', state: 'connected', available: true, stale: false },
  machine: { state }
})

it('lists virtual machines next to devices, with their host, state and the machine record', () => {
  inventory(false, false, undefined, 'ready')
  const results = screen.getByRole('region', { name: 'Device results' })
  expect(within(results).getByRole('link', { name: 'Open Build server' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/machines\/vm\/local\/[^/]+$/)
  )
  expect(within(results).getByRole('link', { name: 'Open Warehouse scanner' })).toBeVisible()
  // The display name replaces the libvirt name; an unowned machine stays in the raw administration list.
  expect(within(results).queryByRole('link', { name: 'Open ci-runner-01' })).toBeNull()
  expect(within(results).queryByRole('link', { name: 'Open unowned-image' })).toBeNull()
  expect(within(results).getByRole('link', { name: 'Open staging-db' })).toBeVisible()
  expect(within(results).getByRole('link', { name: 'Open Build server' })).toHaveAccessibleDescription('Running')
  expect(within(results).getByRole('link', { name: 'Open Windows 11 test' })).toHaveAccessibleDescription('Stopped')
  expect(within(results).getByRole('link', { name: 'Open staging-db' })).toHaveAccessibleDescription('Crashed')
  expect(within(results).getByRole('link', { name: 'Open paused-lab' })).toHaveAccessibleDescription('Paused (By user)')
  expect(within(results).getAllByText(/^Virtual machine · local/).length).toBeGreaterThan(0)
})

it('keeps devices and shows a notice when the virtual machine read fails', () => {
  inventory(false, false, undefined, 'outage')
  expect(screen.getByText('Virtual machines could not be loaded')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Open Warehouse scanner' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Open Build server' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(navigation.refresh).toHaveBeenCalled()
})

it('leaves virtual machines out of the page when the account cannot see them', () => {
  inventory()
  expect(screen.queryByRole('link', { name: 'Open Build server' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Filter & sort' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).queryByRole('radio', { name: 'Virtual machine' })).toBeNull()
  expect(within(dialog).queryByRole('radiogroup', { name: 'Agent' })).toBeNull()
})

it('offers kind, host and tag filters once machines exist', () => {
  inventory(false, false, undefined, 'ready')
  fireEvent.click(screen.getByRole('button', { name: /^Filter & sort/ }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByRole('radio', { name: 'Virtual machine' })).toBeVisible()
  expect(within(dialog).getByRole('radiogroup', { name: 'Agent' })).toBeVisible()
  expect(within(dialog).getByRole('radio', { name: 'lab-2' })).toBeVisible()
  expect(within(dialog).getByRole('radiogroup', { name: 'Tag' })).toBeVisible()
  expect(within(dialog).getByRole('radio', { name: 'linux' })).toBeVisible()
})

it('starts and shuts down selected machines from the selection bar, each kind by its own action', async () => {
  machineActions.startMany.mockResolvedValue(actionOk([actionOk(machineResponse('running'))]))
  machineActions.shutdownMany.mockResolvedValue(actionOk([actionOk(machineResponse('shutoff'))]))
  navigation.params = new URLSearchParams({ source: 'vm' })
  inventory(false, false, undefined, 'ready')
  fireEvent.click(screen.getByRole('button', { name: 'Select machines' }))
  fireEvent.click(screen.getByRole('button', { name: /^Select Windows 11 test/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Select Build server/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
  await screen.findByRole('menu', { name: 'Machine actions' })
  expect(screen.getByRole('menuitem', { name: 'Start 1 item' })).not.toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('menuitem', { name: 'Shut down 1 machine' })).not.toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Start 1 item' }))
  await waitFor(() => expect(machineActions.startMany).toHaveBeenCalledTimes(1))
  expect(machineActions.shutdownMany).not.toHaveBeenCalled()
})

it('starts devices and virtual machines chosen together, and shuts down only the machines', async () => {
  deviceActions.start.mockReturnValue(new Promise(() => {}))
  machineActions.startMany.mockResolvedValue(actionOk([actionOk(machineResponse('running'))]))
  machineActions.shutdownMany.mockResolvedValue(actionOk([actionOk(machineResponse('shutoff'))]))
  inventory(false, false, undefined, 'ready')
  fireEvent.click(screen.getByRole('button', { name: 'Select machines' }))
  const openActions = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    await screen.findByRole('menu', { name: 'Machine actions' })
  }
  fireEvent.click(screen.getByRole('button', { name: /^Select Build server/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Select Checkout terminal/ }))
  await openActions()
  expect(screen.getByRole('menuitem', { name: 'Start 1 item' })).not.toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Shut down 1 machine' }))
  expect(machineActions.shutdownMany).not.toHaveBeenCalled()
  const question = await screen.findByRole('dialog', { name: 'Shut down 1 machine?' })
  fireEvent.click(within(question).getByRole('button', { name: 'Shut down' }))
  await waitFor(() => expect(machineActions.shutdownMany).toHaveBeenCalledTimes(1))
  // The chosen device keeps the selection open once the machines are done.
  await waitFor(() => expect(screen.getByText('1 selected')).toBeVisible())
  fireEvent.click(screen.getByRole('button', { name: /^Select Windows 11 test/ }))
  await openActions()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Start 2 items' }))
  await waitFor(() => expect(machineActions.startMany).toHaveBeenCalledTimes(1))
  expect(deviceActions.start).toHaveBeenCalledTimes(1)
})

it('keeps virtual machines listed when both device reads fail', () => {
  show(
    <MachineInventoryPreview
      empty
      outage
      virtualMachines='ready'
    />
  )
  expect(screen.getByText('Device list could not be refreshed')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Open Build server' })).toBeVisible()
})

it('shows virtual machines as a section of rows in list view, with owners for administrators', () => {
  navigation.params = new URLSearchParams({ view: 'list' })
  inventory(false, false, undefined, 'ready')
  const section = screen.getByRole('region', { name: 'Virtual machines' })
  expect(within(section).getByRole('link', { name: 'Build server' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/machines\/vm\/local\//)
  )
  expect(within(section).getByText(/Virtual machine · local · Alex Kim/)).toBeVisible()
  expect(within(section).getAllByText('ci')).toHaveLength(2)
  expect(within(section).getByText('Running · Stale')).toBeVisible()
  expect(within(section).getByRole('button', { name: 'Start — Windows 11 test' })).toBeVisible()
})

it('lists containers with the other machines only when the page has them', () => {
  navigation.params = new URLSearchParams({ q: 'research browser' })
  inventory()
  expect(screen.queryByRole('link', { name: 'Open Research browser' })).toBeNull()
  unmount?.()

  show(<MachineInventoryPreview containers />)
  expect(screen.getByRole('link', { name: 'Open Research browser' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/machines\/containers\//)
  )
})

it('lists remote desktops with the other machines, and by no state', () => {
  navigation.params = new URLSearchParams({ source: 'remote' })
  show(<MachineInventoryPreview remoteDesktops />)
  expect(screen.getByRole('link', { name: 'Open Office PC' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/machines\/remote\//)
  )
  expect(screen.queryByRole('link', { name: 'Open Research browser' })).toBeNull()
  unmount?.()

  navigation.params = new URLSearchParams({ view: 'list' })
  show(<MachineInventoryPreview remoteDesktops />)
  const section = screen.getByRole('region', { name: 'Remote desktops' })
  expect(within(section).getByText(/Remote desktop · SSH · 192\.168\.1\.20:22 · Alex Kim/)).toBeVisible()
  expect(within(section).getByText('Not opened yet')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Select machines' }))
  expect(within(section).getByRole('checkbox', { name: /^Select Office PC/ })).toBeVisible()
})

it('shows containers as a section of rows in list view and in a selection', () => {
  navigation.params = new URLSearchParams({ view: 'list' })
  show(<MachineInventoryPreview containers />)
  const section = screen.getByRole('region', { name: 'Containers' })
  expect(within(section).getByText(/Container · Accounting · Alex Kim/)).toBeVisible()
  expect(within(section).getByRole('button', { name: 'Start — Office desktop' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Select machines' }))
  fireEvent.click(within(section).getByRole('checkbox', { name: /^Select Office desktop/ }))
  expect(screen.getByText('1 selected')).toBeVisible()
})

it('shows the machines that are known while another kind is still being read', () => {
  const register = vi.fn((_scope: RegisteredScope) => () => {})
  inventory(false, false, register, 'pending')
  expect(screen.getByRole('link', { name: 'Open Checkout terminal' })).toBeVisible()
  // The number of machines would be wrong, and so would saying that there are none.
  expect(screen.queryByText(/^\d+ machines?$/)).toBeNull()
  expect(screen.queryByRole('status', { name: 'Loading devices' })).toBeNull()
  expect(register.mock.calls[0][0].read().items!('Checkout terminal')).toHaveLength(1)
})

it('has a working page before anything is read, with a place for the machines', () => {
  show(<MachineInventory />)
  expect(screen.getByRole('status', { name: 'Loading devices' })).toBeVisible()
  expect(screen.queryByText('No devices yet')).toBeNull()
  expect(screen.getByRole('button', { name: 'Filter & sort' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'New machine' })).toBeDisabled()
})

it('shows the machines of the last visit at once, and lets nobody change them until they are read again', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
  const page = (content: ReactNode) => (
    <QueryClientProvider client={client}>
      <TooltipProvider>{content}</TooltipProvider>
    </QueryClientProvider>
  )
  const { rerender, unmount: leave } = render(page(<MachineInventoryPreview key='first' />), {
    wrapper: withIntl('en')
  })
  unmount = leave
  rerender(page(<MachineInventory key='again' />))
  const tile = screen.getByRole('link', { name: 'Open Checkout terminal' })
  expect(tile).toHaveAttribute('href', expect.stringMatching(/^\/machines\/android\//))
  expect(screen.getByRole('button', { name: 'Select machines' })).toBeDisabled()
  expect(screen.getByRole('link', { name: 'New machine' })).toBeVisible()
  fireEvent.contextMenu(tile)
  const menu = within(await screen.findByRole('menu'))
  expect(menu.getByRole('menuitem', { name: 'Open' })).not.toHaveAttribute('aria-disabled', 'true')
  expect(menu.getByRole('menuitem', { name: 'Select' })).toHaveAttribute('aria-disabled', 'true')
})

it.each(['at once', 'later'])('confirms a refresh whose machines come %s, once all of them are there', async when => {
  type Sources = ComponentProps<typeof MachineInventory>['sources']
  const answer = Promise.withResolvers<VirtualMachineInventory>()
  const page = MachineInventoryPreview({ virtualMachines: 'ready' })
  const { account, sources } = page.props as { account: InventoryAccount; sources: NonNullable<Sources> }
  const Harness = () => {
    const [shown, setShown] = useState(sources)
    navigation.refresh.mockImplementation(() =>
      setShown({
        ...MachineInventoryPreview({ virtualMachines: 'ready' }).props.sources,
        ...(when === 'later' && { virtualMachines: { pending: answer.promise } })
      })
    )
    return (
      <MachineInventory
        account={account}
        sources={shown}
      />
    )
  }
  show(<Harness />)
  const refresh = screen.getByRole('button', { name: 'Refresh devices' })
  fireEvent.click(refresh)
  if (when === 'later') {
    expect(refresh).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('Updated')).toBeNull()
    await act(async () => answer.resolve((sources.virtualMachines as { value: VirtualMachineInventory }).value))
  }
  expect(refresh).not.toHaveAttribute('aria-busy')
  expect(screen.getByText('Updated')).toBeInTheDocument()
})
