import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { servicesPreviewHealth } from '@/features/platform/services/services-preview'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { HostColorsProvider } from '@/shared/model/hosts/host-colors-context'
import { previewFeature } from '@/shared/testing/preview-features'
import { WithQueries } from '@/test/with-queries'
import { DockerOverviewPageClient } from './page-client'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'
import type { DockerHost } from '@/shared/contracts/platform'

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/features/platform/services/docker-operation-limits-section', () => ({
  DockerOperationLimitsSection: () => null
}))
vi.mock('@/features/platform/metrics/docker-metrics-dashboard', () => ({
  DockerMetricsDashboard: () => <div>Metrics loaded</div>
}))

const virtualMachines = (effective: boolean): FeatureFlagManifest => ({
  revision: 1,
  features: [{ ...previewFeature('feature.virtual-machines', 'virtual-machines'), enabled: effective, effective }]
})

const host = (id: string, name: string, overrides: Partial<DockerHost> = {}): DockerHost => ({
  id,
  name,
  isLocal: id === 'local',
  state: 'connected',
  reason: null,
  since: null,
  engine: { serverVersion: '29.1.0', operatingSystem: 'Debian 13', architecture: 'x86_64' },
  ...overrides
})
const local = host('local', 'This host')
const atticId = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'

const show = (hosts: DockerHost[], vmsOn = true, openable = [atticId]) =>
  render(
    <FeatureFlagsProvider manifest={virtualMachines(vmsOn)}>
      <WithQueries>
        <HostColorsProvider
          colors={{}}
          openable={openable}
        >
          <DockerOverviewPageClient
            health={{ value: { ok: true, data: servicesPreviewHealth } }}
            hosts={{ value: hosts }}
          />
        </HostColorsProvider>
      </WithQueries>
    </FeatureFlagsProvider>
  )

describe('the hosts on the Docker overview', () => {
  it('lists none while there is only this host', () => {
    show([local])
    expect(screen.queryByRole('heading', { name: 'Agents' })).toBeNull()
    expect(screen.getByText('Metrics loaded')).toBeVisible()
  })
})
