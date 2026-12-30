import { render, screen, within } from '@testing-library/react'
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
const attic = host(atticId, 'Attic', { state: 'unreachable', reason: 'The agent is not connected.', engine: null })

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

  it('shows the state and engine of each host, and links the other hosts to their pages', () => {
    show([local, attic])
    expect(screen.getByRole('heading', { name: 'Agents' })).toBeVisible()
    const localRow = within(screen.getByRole('row', { name: /This host/ }))
    expect(localRow.getByText('Connected')).toBeVisible()
    expect(localRow.getByText('29.1.0')).toBeVisible()
    expect(localRow.getByText('Debian 13')).toBeVisible()
    expect(localRow.queryByRole('link')).toBeNull()

    const atticRow = within(screen.getByRole('row', { name: /Attic/ }))
    expect(atticRow.getByText('Not reachable')).toBeVisible()
    expect(atticRow.getByRole('link', { name: 'Attic' })).toHaveAttribute('href', `/admin/hosts/${atticId}`)
    expect(screen.getByText('Metrics loaded')).toBeVisible()
  })

  it.each([
    ['connecting', 'Connecting'],
    ['unsupported', 'Not supported']
  ] as const)('names the state %s', (state, name) => {
    show([local, { ...attic, state }])
    expect(within(screen.getByRole('row', { name: /Attic/ })).getByText(name)).toBeVisible()
  })

  it('links this host too where it has a page', () => {
    show([local, attic], true, ['local', atticId])
    expect(screen.getByRole('link', { name: 'This host' })).toHaveAttribute('href', '/admin/hosts/local')
  })

  it('links the hosts while virtual machines are off too', () => {
    show([local, attic], false)
    expect(screen.getByRole('link', { name: 'Attic' })).toHaveAttribute('href', `/admin/hosts/${atticId}`)
  })
})
