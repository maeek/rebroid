import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { SystemResourcesContent } from './system-resources-content'
import type { SystemResources } from '@/shared/contracts/system-resources'
import type { SystemStats } from '@/shared/contracts/system-stats'

const stats: SystemStats = {
  hostname: 'lab-host',
  platform: 'darwin',
  architecture: 'arm64',
  cpu: 'Apple M4 Pro',
  cpuCores: 14,
  cpuUsagePercent: 38.4,
  loadAverage: 6.3,
  totalMemoryBytes: 24 * 1024 ** 3,
  availableMemoryBytes: 6 * 1024 ** 3,
  uptimeSeconds: 10 * 86_400,
  osRelease: '25.2.0',
  nodeVersion: '24.4.0',
  rebroidVersion: 'v1.0.0',
  timeZone: 'Europe/Warsaw',
  addresses: [{ name: 'en0', address: '192.168.1.20', cidr: '192.168.1.20/24', family: 'IPv4' }],
  cpuHistory: [
    ['2026-12-09T10:00:00Z', 20],
    ['2026-12-09T10:00:01Z', 38.4]
  ]
}

describe('a host without its container engine', () => {
  const none: SystemResources = {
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
    unavailable: 'container_engine_unavailable'
  }
  const expectHostAlone = () => {
    expect(screen.getByRole('region', { name: 'CPU' })).toHaveTextContent('38%')
    expect(screen.getByRole('region', { name: 'Memory' })).toHaveTextContent('18 GB of 24 GB in use')
    expect(screen.getByRole('region', { name: 'This host' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Docker storage' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Container engine' })).toBeNull()
    expect(screen.queryByText(/device containers/)).toBeNull()
    expect(screen.queryByRole('link', { name: 'Containers' })).toBeNull()
  }

  it('keeps the real host readings and says that the engine does not answer', () => {
    render(
      <SystemResourcesContent
        systemUtilization={stats}
        resources={none}
      />
    )
    expectHostAlone()
    expect(screen.getByText('Container engine unavailable')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })

  it('says that a deployment has no engine, without offering to try again', () => {
    render(
      <SystemResourcesContent
        systemUtilization={stats}
        resources={{ ...none, unavailable: 'feature_unsupported' }}
      />
    )
    expectHostAlone()
    expect(screen.getByText(/^This deployment has no container engine\./)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('shows the host without a notice when Docker was turned off', () => {
    render(
      <SystemResourcesContent
        systemUtilization={stats}
        resources={{ ...none, unavailable: 'feature_unsupported' }}
        engineLeftOut
      />
    )
    expectHostAlone()
    expect(screen.queryByText('No container engine')).toBeNull()
    expect(screen.queryByText('Container resources unavailable')).toBeNull()
  })

  it('reports one failure when the host cannot be read either', () => {
    render(
      <SystemResourcesContent
        systemError
        engineLeftOut
      />
    )
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryByRole('region', { name: 'CPU' })).toBeNull()
  })

  it('names the engine in Polish', () => {
    renderWithLocale(
      <SystemResourcesContent
        systemUtilization={stats}
        resources={none}
      />,
      'pl'
    )
    expect(screen.getByText('Silnik kontenerów jest niedostępny')).toBeVisible()
  })
})

describe('resource outage scope', () => {
  it('replaces all dependent sections with one page failure when nothing loaded', () => {
    render(
      <SystemResourcesContent
        systemError
        resourcesError
      />
    )
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 2, name: 'Resources unavailable' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'CPU' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Memory' })).toBeNull()
  })

  it('keeps independent host data available during an orchestrator outage', () => {
    render(
      <SystemResourcesContent
        systemUtilization={stats}
        resourcesError
      />
    )
    expect(screen.getByText('lab-host · macOS arm64 · Apple M4 Pro, 14 cores · up 10 days')).toBeVisible()
    expect(screen.getByRole('region', { name: 'CPU' })).toHaveTextContent('38%')
    expect(screen.getByRole('region', { name: 'CPU' })).toHaveTextContent('load 6.3')
    expect(screen.getByRole('region', { name: 'Memory' })).toHaveTextContent('75%')
    expect(screen.getByRole('region', { name: 'Memory' })).toHaveTextContent('18 GB of 24 GB in use')
    expect(screen.getByText('Container resources unavailable')).toBeVisible()
    expect(screen.queryByText('Host resources unavailable')).toBeNull()
  })

  it('names the running Rebroid release in the host details', () => {
    render(
      <SystemResourcesContent
        systemUtilization={stats}
        resourcesError
      />
    )
    const host = screen.getByRole('region', { name: 'This host' })
    expect(host).toHaveTextContent('Rebroidv1.0.0')
  })

  it('shows ready Docker metrics while the host sample is loading', () => {
    render(
      <SystemResourcesContent
        systemLoading
        resources={{
          hostMemoryBytes: null,
          hostCpuCores: null,
          dockerRootAvailableBytes: null,
          containersTotal: 24,
          containersRunning: 2,
          containersStopped: 22,
          managedContainersCpuUsagePercent: 0,
          managedContainersMemoryUsageBytes: 0,
          containerStatsCollectedAt: null,
          containerStatsSampled: 2,
          containers: []
        }}
      />
    )
    expect(screen.getByRole('region', { name: 'CPU' })).not.toHaveTextContent('%')
    expect(screen.getByRole('region', { name: 'Docker storage' })).toHaveTextContent(
      'Docker did not report its storage.'
    )
    expect(screen.getByRole('heading', { name: /24 device containers · 2 running · 22 stopped/ })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Containers' })).toHaveAttribute('href', '/admin/docker/containers')
  })

  it('keeps the container retry available while the host retry is pending', () => {
    const resources: SystemResources = {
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
      containers: []
    }
    render(
      <SystemResourcesContent
        resources={resources}
        systemError
        resourcesError
        isRefreshingSystem
      />
    )
    const hostRetry = screen.getByRole('button', { name: 'Retrying…' })
    const containerRetry = screen.getByRole('button', { name: 'Try again' })
    expect(hostRetry).toBeDisabled()
    expect(hostRetry).toHaveAttribute('aria-busy', 'true')
    expect(containerRetry).toBeEnabled()
  })

  it('flags high memory and low Docker storage in words', () => {
    render(
      <SystemResourcesContent
        systemUtilization={{ ...stats, availableMemoryBytes: 1024 ** 3 }}
        resources={{
          hostMemoryBytes: null,
          hostCpuCores: null,
          dockerRootAvailableBytes: 2 * 1024 ** 3,
          containersTotal: 1,
          containersRunning: 1,
          containersStopped: 0,
          managedContainersCpuUsagePercent: 4,
          managedContainersMemoryUsageBytes: 2 * 1024 ** 3,
          containerStatsCollectedAt: '2026-12-09T10:00:00Z',
          containerStatsSampled: 1,
          containers: []
        }}
      />
    )
    expect(screen.getByRole('region', { name: 'Memory' })).toHaveTextContent('High')
    expect(screen.getByRole('region', { name: 'Memory' })).toHaveTextContent('devices 2 GB')
    expect(screen.getByRole('region', { name: 'Docker storage' })).toHaveTextContent('Low on space.')
    expect(screen.getByText('Devices use 4% CPU and 2 GB memory.')).toBeVisible()
  })

  it('describes the host and device containers in Polish', () => {
    renderWithLocale(
      <SystemResourcesContent
        systemUtilization={stats}
        resources={{
          hostMemoryBytes: null,
          hostCpuCores: null,
          dockerRootAvailableBytes: null,
          containersTotal: 22,
          containersRunning: 2,
          containersStopped: 20,
          managedContainersCpuUsagePercent: 4,
          managedContainersMemoryUsageBytes: 2 * 1024 ** 3,
          containerStatsCollectedAt: '2026-12-09T10:00:00Z',
          containerStatsSampled: 1,
          containers: []
        }}
      />,
      'pl'
    )
    expect(screen.getByText('lab-host · macOS arm64 · Apple M4 Pro, 14 rdzeni · czas pracy: 10 dni')).toBeVisible()
    expect(screen.getByRole('region', { name: 'CPU' })).toHaveTextContent('obciążenie 6,3')
    expect(
      screen.getByRole('heading', { name: /22 kontenery urządzeń · uruchomione: 2 · zatrzymane: 20/ })
    ).toBeVisible()
    expect(screen.getByText('Urządzenia używają 4% CPU i 2 GB pamięci (próbki z 1 z 2).')).toBeVisible()
  })
})
