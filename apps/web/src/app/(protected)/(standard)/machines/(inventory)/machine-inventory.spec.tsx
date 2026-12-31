// @vitest-environment jsdom
import { type ComponentProps, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@testing-library/jest-dom/vitest'
import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { WorkspaceSearchContext, type RegisteredScope } from '@/shared/ui/workspace-search/search-context'
import { withIntl } from '@/test/intl-provider'
import { MachineInventoryPreview } from './machine-inventory-preview'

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

it('shows the machines that are known while another kind is still being read', () => {
  const register = vi.fn((_scope: RegisteredScope) => () => {})
  inventory(false, false, register, 'pending')
  expect(screen.getByRole('link', { name: 'Open Checkout terminal' })).toBeVisible()
  // The number of machines would be wrong, and so would saying that there are none.
  expect(screen.queryByText(/^\d+ machines?$/)).toBeNull()
  expect(screen.queryByRole('status', { name: 'Loading devices' })).toBeNull()
  expect(register.mock.calls[0][0].read().items!('Checkout terminal')).toHaveLength(1)
})
