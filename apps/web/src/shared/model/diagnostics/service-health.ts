import type { OrchestratorHealth, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

export type DisplayServiceHealth = Omit<ServiceHealth, 'status'> & {
  status: ServiceHealth['status'] | 'degraded'
}

export const isOptionalServiceVisible = (feature?: FeatureFlagState, health?: ServiceHealth) =>
  feature ? feature.enabled && feature.supported : health?.status !== 'disabled'

/**
 * How the console shows a service's health. `label` and the unknown `description` are English; translate `status`
 * with `useServiceHealthState` (sharedModel.serviceHealth) in UI code. `description` otherwise is the service's own
 * message, shown as received.
 */
export const serviceHealthState = (health?: DisplayServiceHealth) => {
  if (!health)
    return {
      status: 'unknown',
      label: 'Unknown',
      tone: 'warning',
      description: 'Service health could not be checked.'
    } as const
  const states = {
    healthy: { status: 'healthy', label: 'Healthy', tone: 'success' },
    unhealthy: { status: 'unhealthy', label: 'Unhealthy', tone: 'warning' },
    degraded: { status: 'degraded', label: 'Degraded', tone: 'warning' },
    offline: { status: 'offline', label: 'Offline', tone: 'danger' },
    disabled: { status: 'disabled', label: 'Disabled', tone: 'neutral' }
  } as const
  return { ...states[health.status], description: health.message }
}

/** What makes the whole system degraded. Optional backends listed under other keys never do. */
export const failingServices = ({ services }: Pick<OrchestratorHealth, 'services'>) => {
  const { orchestrator, docker, runtime, display, firewall, ocr } = services
  return [orchestrator, docker, runtime, display, firewall, ocr].filter(
    service => !service.ok && service.status !== 'disabled'
  )
}

export const dockerRuntimeHealth = (health: Pick<OrchestratorHealth, 'services'>): DisplayServiceHealth => {
  const { docker, runtime } = health.services
  if (!docker.ok) return docker
  // Not checked while Android is off, which says nothing about Docker.
  if (runtime.status === 'disabled') return docker
  if (!runtime.ok) return { ...runtime, status: 'degraded' }
  return {
    ...docker,
    message: 'Docker API is reachable and the container runtime supports privileged app containers.'
  }
}
