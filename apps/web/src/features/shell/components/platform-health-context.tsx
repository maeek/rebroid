'use client'

import { createContext, useContext, useEffect, useEffectEvent, useRef, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import {
  dockerRuntimeHealth,
  serviceHealthState,
  type DisplayServiceHealth
} from '@/shared/model/diagnostics/service-health'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import type { OrchestratorHealth, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { NavigationHealthId } from '@/shared/navigation/area'

type ServiceState = ReturnType<typeof serviceHealthState>
type ServiceIssue = Exclude<ServiceState, { label: 'Healthy' }>
export type NavigationHealthStatus = {
  label: ServiceIssue['label'] | 'Checking'
  tone: ServiceIssue['tone']
  description: string
}

type HealthDescriptions = { checking: string; unknown: string; degraded: string }

const getSystemStatus = (
  descriptions: HealthDescriptions,
  health?: OrchestratorHealth,
  error?: unknown
): NavigationHealthStatus | undefined => {
  if (error) return { label: 'Unknown', tone: 'warning', description: descriptions.unknown }
  if (!health) return { label: 'Checking', tone: 'neutral', description: descriptions.checking }
  if (!health.services.orchestrator.ok) {
    return { label: 'Offline', tone: 'danger', description: health.services.orchestrator.message }
  }
  if (health.ok) return undefined
  // Optional backends listed under other keys never change the overall status.
  const { orchestrator, docker, runtime, display, firewall, ocr } = health.services
  const reasons = [orchestrator, docker, runtime, display, firewall, ocr]
    .filter(service => !service.ok && service.status !== 'disabled')
    .map(service => service.message.trim())
    .filter(Boolean)
  return {
    label: 'Degraded',
    tone: 'warning',
    description: [...new Set(reasons)].join(' ') || descriptions.degraded
  }
}

const serviceIssue = (service?: DisplayServiceHealth) => {
  const state = serviceHealthState(service)
  return state.label === 'Healthy' ? undefined : state
}

const isServiceHealth = (reported: ServiceHealth | Record<string, ServiceHealth>): reported is ServiceHealth =>
  typeof reported.status === 'string'

/**
 * The health to show for one key of the answer. An optional backend reports several entries under its key, such as one
 * per host, of which the worst counts. Undefined when there is nothing to report, as for a backend that is off.
 */
const reportedHealth = (reported?: ServiceHealth | Record<string, ServiceHealth>): ServiceHealth | undefined => {
  if (!reported || isServiceHealth(reported)) return reported
  const failing = Object.values(reported).filter(entry => !entry.ok && entry.status !== 'disabled')
  return failing.find(entry => entry.status === 'offline') ?? failing[0]
}

/** The orchestrator checks its services when asked, so there is no change to announce. */
const healthIntervalMs = 30_000

type StatusOf = (id: NavigationHealthId) => NavigationHealthStatus | undefined

const PlatformHealthContext = createContext<StatusOf>(() => undefined)

export const PlatformHealthProvider = ({ polling, children }: { polling: boolean; children: ReactNode }) => {
  const t = useTranslations('shell.health')
  const descriptions = { checking: t('checking'), unknown: t('unknown'), degraded: t('degraded') }
  const checking = { label: 'Checking', tone: 'neutral', description: descriptions.checking } as const
  const { data, error, mutate } = usePollingQuery<OrchestratorHealth>(
    'orchestrator:health',
    ({ signal }) => getBff<OrchestratorHealth>('/api/bff/platform/health', signal),
    { enabled: polling, intervalMs: healthIntervalMs }
  )
  const live = useStreamLive()
  const lastLive = useRef(live)
  const readAgain = useEffectEvent(() => void mutate({ restart: true }))
  useEffect(() => {
    if (lastLive.current === live) return
    lastLive.current = live
    // The stream drops when the orchestrator does and is live again once it answers.
    readAgain()
  }, [live])
  const health = error ? undefined : data
  const statusOf: StatusOf = id => {
    if (id === 'system') return getSystemStatus(descriptions, health, error)
    if (!health) return error ? serviceIssue() : checking
    const service = id === 'docker' ? dockerRuntimeHealth(health) : reportedHealth(health.services[id])
    return service && serviceIssue(service)
  }

  return <PlatformHealthContext.Provider value={statusOf}>{children}</PlatformHealthContext.Provider>
}

/** Reads the status of a navigation entry, which has none while its service is healthy. */
export const usePlatformHealth = () => useContext(PlatformHealthContext)
