import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DockerOverviewPageClient } from '@/features/platform/pages/docker-overview/page-client'
import { serviceHealthState } from '@/shared/model/diagnostics/service-health'
import { WithQueries } from '@/test/with-queries'
import { OrchestratorServicePage } from './infrastructure-service-page'
import { servicesPreviewHealth } from './services-preview'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

const { refresh, limits, metrics } = vi.hoisted(() => ({ refresh: vi.fn(), limits: vi.fn(), metrics: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh }) }))
vi.mock('./docker-operation-limits-section', () => ({
  DockerOperationLimitsSection: () => {
    limits()
    return <div>Limits loaded</div>
  }
}))
vi.mock('@/features/platform/metrics/docker-metrics-dashboard', () => ({
  DockerMetricsDashboard: (props: { limits?: React.ReactNode }) => {
    metrics()
    return (
      <div>
        <div>Metrics loaded</div>
        {props.limits}
      </div>
    )
  }
}))

const DockerPage = ({ health }: { health: OrchestratorHealth | null }) => (
  <WithQueries>
    <DockerOverviewPageClient
      health={{ value: health ? { ok: true, data: health } : { ok: false, failure: { kind: 'unavailable' } } }}
    />
  </WithQueries>
)

describe('infrastructure service availability', () => {
  it('starts the metrics and limits of Docker before its health is known', () => {
    render(
      <WithQueries>
        <DockerOverviewPageClient />
      </WithQueries>
    )
    expect(screen.getByText('Metrics loaded')).toBeVisible()
    expect(screen.getByText('Limits loaded')).toBeVisible()
    expect(screen.queryByText('Unknown')).toBeNull()
    limits.mockClear()
    metrics.mockClear()
  })

  it('links from the orchestrator connection to its container Logs tab', async () => {
    render(
      <OrchestratorServicePage
        apiUrl='http://orchestrator:4100'
        source={{
          value: {
            initialHealth: servicesPreviewHealth,
            pendingContainers: Promise.resolve({
              orchestrator: { id: 'orchestrator-id', name: 'rebroid-orchestrator' }
            })
          }
        }}
      />
    )
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent('Healthy')
    expect(screen.queryByText('Orchestrator API is responding.')).toBeNull()
    const service = screen.getByRole('region', { name: 'Service' })
    await within(service).findByRole('link', { name: 'View logs' })
    expect(within(service).getByRole('link', { name: 'rebroid-orchestrator' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/orchestrator-id'
    )
    expect(within(service).getByRole('link', { name: 'View logs' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/orchestrator-id/logs'
    )
    expect(
      within(screen.getByRole('region', { name: 'Related settings' }))
        .getAllByRole('link')
        .map(link => link.getAttribute('href'))
    ).toEqual(['/admin/docker', '/admin/android/defaults'])
  })

  it('shows one warning without mounting dependent requests and recovers after refresh', () => {
    const { rerender } = render(<DockerPage health={null} />)
    expect(screen.getByRole('navigation', { name: 'breadcrumb' })).toHaveTextContent('AdministrationDocker')
    expect(screen.getByRole('status')).toHaveAttribute('data-tone', 'warning')
    expect(screen.getByRole('status')).toHaveTextContent('Unknown')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Docker activity' })).toBeNull()
    expect(limits).not.toHaveBeenCalled()
    expect(metrics).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(refresh).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
    rerender(<DockerPage health={servicesPreviewHealth} />)
    expect(screen.getByText('Limits loaded')).toBeVisible()
    expect(screen.getByText('Metrics loaded')).toBeVisible()
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent('Healthy')
    expect(screen.queryByText('Unknown')).toBeNull()
  })

  it('suppresses downstream requests when the orchestrator is explicitly offline', () => {
    render(
      <DockerPage
        health={{
          ...servicesPreviewHealth,
          services: {
            ...servicesPreviewHealth.services,
            orchestrator: { ok: false, status: 'offline', message: 'Offline' }
          }
        }}
      />
    )
    expect(limits).not.toHaveBeenCalled()
    expect(metrics).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('orchestrator could not be reached')
  })

  it('keeps orchestrator-owned diagnostics available when only Docker is offline', () => {
    render(
      <DockerPage
        health={{
          ...servicesPreviewHealth,
          services: {
            ...servicesPreviewHealth.services,
            docker: { ok: false, status: 'offline', message: 'Docker is offline.' }
          }
        }}
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Docker is offline.')
    expect(screen.getByText('Limits loaded')).toBeVisible()
    expect(screen.getByText('Metrics loaded')).toBeVisible()
  })

  it('uses warning for unknown health while disabled services remain neutral', () => {
    expect(serviceHealthState().tone).toBe('warning')
    expect(serviceHealthState({ ok: false, status: 'disabled', message: 'Disabled' }).tone).toBe('neutral')
  })
})
