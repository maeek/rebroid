import {
  dockerMetricsSnapshotSchema,
  orchestratorDiagnosticsSchema,
  serviceHealthSchema
} from '@rebroid/core/contracts/diagnostics'
import { systemResourceCapacitySchema, systemResourcesSchema } from '@rebroid/core/contracts/system-resources'
import { z } from 'zod'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, request } from '../request'
import { displaySidecarSessionSchema } from './schemas'
import type { ServiceHealth } from '@/shared/contracts/diagnostics'

const externalViewerSessions = '/devices/external/viewer-sessions'

const withoutEmbeddedLogs = (health: ServiceHealth): ServiceHealth => {
  if (!health.details || !('recentLogs' in health.details)) return health
  const details = { ...health.details }
  delete details.recentLogs
  return { ...health, details }
}

export const orchestratorDiagnosticsClient = {
  healthSummary(signal?: AbortSignal) {
    return emptyRequest('/diagnostics/summary', orchestratorDiagnosticsSchema, { signal })
  },

  dockerMetrics(signal?: AbortSignal) {
    return emptyRequest('/metrics/docker', dockerMetricsSnapshotSchema, { signal })
  },

  async displaySidecarHealth() {
    return withoutEmbeddedLogs(await request('/platform/display-sidecar/health', undefined, serviceHealthSchema))
  },

  async repairDisplaySidecar() {
    return withoutEmbeddedLogs(
      await request('/platform/display-sidecar/repair', { method: 'POST', timeoutMs: 90_000 }, serviceHealthSchema)
    )
  },

  listDisplaySidecarSessions(provider: 'managed' | 'external' = 'managed') {
    const path = provider === 'external' ? externalViewerSessions : '/platform/display-sidecar/sessions'
    return emptyRequest(path, z.array(displaySidecarSessionSchema))
  },

  releaseDisplaySidecarSession(id: string, signal?: AbortSignal, external = false) {
    const path = external ? externalViewerSessions : '/platform/display-sidecar/sessions'
    return emptyRequest(`${path}/${encodePathSegment(id)}`, displaySidecarSessionSchema, {
      method: 'DELETE',
      signal
    })
  },

  getSystemResources(signal?: AbortSignal) {
    return emptyRequest('/platform/system-resources', systemResourcesSchema, { signal })
  },

  getSystemResourceCapacity() {
    return emptyRequest('/platform/system-resources/capacity', systemResourceCapacitySchema)
  }
}
