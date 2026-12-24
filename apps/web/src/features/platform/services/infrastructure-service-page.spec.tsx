import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DockerOverviewPageClient } from '@/features/platform/pages/docker-overview/page-client'
import { serviceHealthState } from '@/shared/model/diagnostics/service-health'
import { OrchestratorServicePage } from './infrastructure-service-page'
import { servicesPreviewHealth } from './services-preview'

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

describe('infrastructure service availability', () => {
  it('links from the orchestrator connection to its container Logs tab', async () => {
    render(
      <OrchestratorServicePage
        initialHealth={servicesPreviewHealth}
        apiUrl='http://orchestrator:4100'
        pendingContainers={Promise.resolve({ orchestrator: { id: 'orchestrator-id', name: 'rebroid-orchestrator' } })}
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
    const { rerender } = render(<DockerOverviewPageClient initialHealth={null} />)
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
    rerender(<DockerOverviewPageClient initialHealth={servicesPreviewHealth} />)
    expect(screen.getByText('Limits loaded')).toBeVisible()
    expect(screen.getByText('Metrics loaded')).toBeVisible()
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent('Healthy')
    expect(screen.queryByText('Unknown')).toBeNull()
  })

  it('suppresses downstream requests when the orchestrator is explicitly offline', () => {
    render(
      <DockerOverviewPageClient
        initialHealth={{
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
      <DockerOverviewPageClient
        initialHealth={{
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
