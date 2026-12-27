import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { previewFeature } from '@/shared/testing/preview-features'
import { PlatformOverviewPageClient } from './platform-overview-page-client'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'
import type { SystemResources } from '@/shared/contracts/system-resources'

vi.mock('next/navigation', () => ({ usePathname: () => '/admin', useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const resourcesUrl = '/api/bff/platform/resources'
const unread: SystemResources = {
  hostMemoryBytes: null,
  hostCpuCores: null,
  dockerRootAvailableBytes: null,
  containersTotal: 0,
  containersRunning: 0,
  containersStopped: 0,
  managedContainersCpuUsagePercent: 0,
  managedContainersMemoryUsageBytes: 0,
  containerStatsCollectedAt: null,
  containerStatsSampled: 0,
  containers: [],
  unavailable: 'feature_unsupported'
}
const operations = {
  collectedAt: '2026-12-09T10:00:00Z',
  failedCount: 0,
  pendingCount: 0,
  runningCount: 0,
  deviceCount: 0,
  activeRunCount: 0,
  activeRuns: [],
  workflowCatalogAvailable: true
}

const overview = (docker: Partial<FeatureFlagState>) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <FeatureFlagsProvider
      manifest={{ revision: 1, features: [{ ...previewFeature('feature.docker', 'docker'), ...docker }] }}
    >
      <TooltipProvider>
        <PlatformOverviewPageClient
          ownerId='admin'
          administrator
        />
      </TooltipProvider>
    </FeatureFlagsProvider>
  </QueryClientProvider>
)

const resourceReads = () => vi.mocked(getBff).mock.calls.filter(([url]) => url === resourcesUrl)

describe('Overview capacity', () => {
  let resources: SystemResources

  beforeEach(() => {
    resources = unread
    vi.mocked(getBff).mockImplementation(url => {
      if (url === resourcesUrl) return Promise.resolve(resources)
      return Promise.resolve(String(url).includes('operations') ? operations : [])
    })
  })

  it('names a missing engine that Docker needs, without a link to the closed Docker page', async () => {
    render(overview({ supported: false, effective: false }))
    expect(await screen.findByText('No container engine')).toBeVisible()
    expect(screen.getByText('Capacity')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Diagnostics' })).toBeNull()
  })

  it('leaves Capacity out, reads nothing for it and still refreshes where Docker was turned off', async () => {
    render(overview({ enabled: false, supported: false, effective: false }))
    expect(await screen.findByText('All clear')).toBeVisible()
    expect(screen.queryByText('Capacity')).toBeNull()

    const refresh = screen.getByRole('button', { name: 'Refresh' })
    fireEvent.click(refresh)
    await waitFor(() => expect(refresh).toBeEnabled())
    expect(resourceReads()).toHaveLength(0)
  })

  it('leaves Capacity out once an engine that is there stops answering while Docker is off', async () => {
    resources = { ...unread, unavailable: 'container_engine_unavailable' }
    render(overview({ enabled: false, effective: false }))
    await waitFor(() => expect(resourceReads()).toHaveLength(1))
    await waitFor(() => expect(screen.queryByText('Capacity')).toBeNull())
    expect(screen.queryByText('Container engine unavailable')).toBeNull()
  })

  it('reads the capacity again on refresh and replaces the notice with it', async () => {
    resources = { ...unread, unavailable: 'container_engine_unavailable' }
    render(overview({}))
    expect(await screen.findByText('Container engine unavailable')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Diagnostics' })).toHaveAttribute('href', '/admin/docker')

    resources = { ...unread, unavailable: undefined, containersTotal: 3, containersRunning: 2, containersStopped: 1 }
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('2/3')).toBeVisible()
    expect(screen.queryByText('Container engine unavailable')).toBeNull()
  })
})
