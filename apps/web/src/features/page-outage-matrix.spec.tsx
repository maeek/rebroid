import { isValidElement, Suspense, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CreateAppPageEntry } from '@/features/applications/pages/create-app/page-entry'
import { DevicesPageEntry } from '@/features/applications/pages/devices/page-entry'
import { AutomationTracesPageEntry } from '@/features/automations/pages/automation-traces/page-entry'
import { FirewallPageEntry } from '@/features/platform/pages/firewall/page-entry'
import PlatformFeaturesPageEntry from '@/features/platform/pages/platform-features/page-entry'
import { PlatformOverviewPageEntry } from '@/features/platform/pages/platform-overview/page-entry'
import { loadRuntimeContainersPageData } from '@/features/platform/pages/runtime-containers/page-data.server'
import { RuntimeContainersPageEntry } from '@/features/platform/pages/runtime-containers/page-entry'
import { CustomRuntimeImageBuilderPageEntry } from '@/features/platform/pages/runtime-image-builder/custom-page-entry'
import { RuntimeImageBuilderPageEntry } from '@/features/platform/pages/runtime-image-builder/page-entry'
import { CastingPageEntry } from '@/features/settings/casting/pages/casting/page-entry'
import AiProviderDetailPageEntry from '@/features/settings/orchestrator/pages/ai-provider-detail/page-entry'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { WorkspaceSearchContext } from '@/shared/ui/workspace-search/search-context'

const { health, load, currentUser, machines } = vi.hoisted(() => ({
  machines: {
    apps: vi.fn(),
    external: vi.fn(),
    flags: vi.fn(),
    virtualMachines: vi.fn()
  },
  currentUser: vi.fn(() => Promise.resolve({ id: 'preview-admin', isPlatformAdmin: true })),
  health: vi.fn(() => Promise.resolve({ services: { orchestrator: { ok: false } } })),
  load: vi.fn()
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  unstable_rethrow: vi.fn()
}))
// Server Component entries translate on the server; the client test project has no request config.
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('@/server/auth/authorization', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/auth/authorization')>()),
  getCurrentUser: currentUser,
  requireAdmin: vi.fn()
}))
vi.mock('@/server/orchestrator/orchestrator-page-read', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/orchestrator-page-read')>()),
  getOrchestratorPageHealth: health
}))
vi.mock('@/features/applications/pages/create-app/page-data.server', () => ({ getCreateAppPageData: load }))
vi.mock('@/features/applications/pages/apps-list/page-data.server', () => ({ getAppsListPageData: machines.apps }))
vi.mock('@/features/applications/pages/devices/virtual-machine-inventory.server', () => ({
  loadVirtualMachineInventory: machines.virtualMachines
}))
vi.mock('@/server/orchestrator/external-devices/operations', () => ({ loadExternalDeviceInventory: machines.external }))
vi.mock('@/server/orchestrator/features', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/features')>()),
  loadFeatureFlags: machines.flags
}))
vi.mock('@/shared/model/virtual-machines/virtual-machine-event-stream', () => ({
  startVirtualMachineStream: () => () => undefined
}))
vi.mock('@/server/recent-apps/store', () => ({ listStoredRecentApps: () => [] }))
vi.mock('@/server/orchestrator/current-user', () => ({
  getCurrentUserContext: () => Promise.resolve({ permissions: { 'applications:create': true } })
}))
vi.mock('@/features/automations/pages/automation-traces/page-data.server', () => ({
  loadAutomationTracesPageData: load
}))
vi.mock('@/features/platform/pages/firewall/page-data.server', () => ({
  loadFirewallPageData: load
}))
vi.mock('@/features/platform/pages/platform-features/page-data.server', () => ({ loadPlatformFeatures: load }))
vi.mock('@/features/platform/pages/runtime-containers/page-data.server', () => ({
  loadRuntimeContainersPageData: vi.fn()
}))
vi.mock('@/features/platform/pages/runtime-image-builder/page-data.server', () => ({
  loadRuntimeImageBuilderPageData: load
}))
vi.mock('@/features/platform/pages/runtime-image-builder/gapps-page-data.server', () => ({
  loadRuntimeGappsBuilderPageData: load
}))
vi.mock('@/features/settings/casting/pages/casting/page-data.server', () => ({
  loadCastingPageData: load
}))
vi.mock('@/features/settings/orchestrator/pages/ai-provider-detail/page-data.server', () => ({
  getAiProviderDetailPageData: load
}))

const resolveBoundary = async (entry: ReactNode | Promise<ReactNode>) => {
  let node: ReactNode = await entry
  for (let depth = 0; depth < 5; depth += 1) {
    if (!isValidElement<{ children?: ReactNode }>(node)) throw new Error('Expected a server page element')
    if (node.type === PlatformRouteUnavailable) return node
    if (node.type === OrchestratorPageBoundary) {
      return OrchestratorPageBoundary(node.props as unknown as Parameters<typeof OrchestratorPageBoundary>[0])
    }
    // These are server React elements, not mounted DOM nodes.
    // eslint-disable-next-line testing-library/no-node-access
    if (node.type === Suspense) node = await node.props.children
    else if (typeof node.type === 'function') {
      const component = node.type as (props: unknown) => ReactNode | Promise<ReactNode>
      node = await component(node.props)
    } else throw new Error('Page did not reach its outage boundary')
  }
  throw new Error('Page did not reach its outage boundary')
}

describe('runtime page outage matrix', () => {
  it.each([
    ['Administration', () => PlatformOverviewPageEntry()],
    ['Android device', () => CreateAppPageEntry()],
    ['Image builder', () => RuntimeImageBuilderPageEntry()],
    ['Custom image', () => CustomRuntimeImageBuilderPageEntry()],
    ['Features', () => PlatformFeaturesPageEntry()],
    ['Display', () => CastingPageEntry()],
    ['AI provider', () => AiProviderDetailPageEntry({ params: Promise.resolve({ providerId: 'example' }) })],
    ['Runs', () => AutomationTracesPageEntry({ workflowId: 'example' })]
  ] as const)('%s renders one page failure without starting dependent loaders', async (title, entry) => {
    render(await resolveBoundary(entry()))
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
    expect(screen.queryByRole('table')).toBeNull()
    expect(load).not.toHaveBeenCalled()
  })

  it('shows the page without requesting platform health for a regular account', async () => {
    currentUser.mockResolvedValueOnce({ id: 'preview-operator', isPlatformAdmin: false })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FeatureFlagsProvider manifest={null}>{await PlatformOverviewPageEntry()}</FeatureFlagsProvider>
      </QueryClientProvider>
    )
    expect(screen.getByRole('heading', { name: 'Administration' })).toBeVisible()
    expect(screen.queryByText('Capacity')).toBeNull()
    expect(screen.queryByText('Needs attention')).toBeNull()
    expect(health).not.toHaveBeenCalled()
  })

  it('keeps the firewall page refreshable during an orchestrator outage and skips dependent reads', async () => {
    const page = await resolveBoundary(FirewallPageEntry())
    render(<FeatureFlagsProvider manifest={null}>{page}</FeatureFlagsProvider>)
    expect(screen.getByRole('heading', { level: 1, name: 'Firewall' })).toBeVisible()
    expect(screen.getByText('Firewall settings unavailable')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
    expect(screen.queryByRole('table')).toBeNull()
    expect(load).not.toHaveBeenCalled()
  })

  it('preserves a runtime inventory request reference without rendering an empty grid', async () => {
    vi.mocked(loadRuntimeContainersPageData).mockRejectedValueOnce(
      new OrchestratorRequestError('private endpoint', 503, 'inventory-ref')
    )
    render(await resolveBoundary(RuntimeContainersPageEntry({ searchParams: Promise.resolve({ page: '2' }) })))
    expect(screen.getByRole('heading', { level: 1, name: 'Containers' })).toBeVisible()
    fireEvent.click(screen.getByText('Error details'))
    expect(screen.getByText('Reference: inventory-ref')).toBeVisible()
    expect(screen.queryByRole('table')).toBeNull()
    expect(loadRuntimeContainersPageData).toHaveBeenCalledWith({ page: '2' })
  })

  it('names the container engine when it does not answer the Docker pages', async () => {
    const silent = new OrchestratorRequestError('connect ENOENT', 503, 'engine-ref', {
      code: 'container_engine_unavailable'
    })
    vi.mocked(loadRuntimeContainersPageData).mockRejectedValueOnce(silent)
    const list = render(await resolveBoundary(RuntimeContainersPageEntry({})))
    expect(screen.getByRole('alert')).toHaveTextContent('Container engine unavailable')
    expect(screen.getByRole('alert')).toHaveTextContent('Rebroid got no answer from Docker or Podman.')
    expect(screen.queryByText('Unable to reach the runtime service')).toBeNull()
    list.unmount()

    health.mockResolvedValueOnce({ services: { orchestrator: { ok: true } } })
    load.mockRejectedValueOnce(silent)
    render(await resolveBoundary(CustomRuntimeImageBuilderPageEntry()))
    expect(screen.getByRole('heading', { level: 1, name: 'Custom image' })).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('Container engine unavailable')
    load.mockClear()
  })

  it('propagates a runtime inventory permission failure', async () => {
    const denied = new OrchestratorRequestError('denied', 403)
    vi.mocked(loadRuntimeContainersPageData).mockRejectedValueOnce(denied)
    await expect(resolveBoundary(RuntimeContainersPageEntry({}))).rejects.toBe(denied)
  })

  it('keeps devices on the Machines page and shows a notice in place of the machines when their read fails', async () => {
    const { inventoryPreviewManaged } = await import('@/features/applications/pages/devices/inventory-preview-data')
    const { virtualMachineAbilities } = await import('@/shared/permissions/virtual-machines')
    machines.apps.mockResolvedValue(inventoryPreviewManaged)
    machines.flags.mockResolvedValue({ revision: 1, features: [] })
    machines.virtualMachines.mockResolvedValue({
      status: 'unavailable',
      abilities: virtualMachineAbilities({}, true)
    })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
        <TooltipProvider>
          <WorkspaceSearchContext.Provider
            value={{ register: () => () => {}, open: vi.fn(), host: null, gridReaders: new Map() }}
          >
            <FeatureFlagsProvider manifest={null}>{await DevicesPageEntry()}</FeatureFlagsProvider>
          </WorkspaceSearchContext.Provider>
        </TooltipProvider>
      </QueryClientProvider>
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Machines' })).toBeVisible()
    expect(screen.getByText('Virtual machines could not be loaded')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open Warehouse scanner' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
    expect(screen.queryByRole('link', { name: /^Open .*server$/ })).toBeNull()
  })
})
