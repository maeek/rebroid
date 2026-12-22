import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { logger } from '@/server/observability/logger'
import { orchestratorBackupsClient } from '@/server/orchestrator/backups/client'
import { orchestratorDiagnosticsClient } from '@/server/orchestrator/diagnostics/client'
import { orchestratorEgressGatewaysClient } from '@/server/orchestrator/egress-gateways/client'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readAiProviderBillingIssues } from '@/server/orchestrator/settings/ai-provider-billing-query'
import { getSystemStats } from '@/server/platform/system-stats'
import { isActiveBackupJob } from '@/shared/model/backups/backup-presentation'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import type { BackupJob } from '@/shared/contracts/backups'
import type { OverviewAlertInputs, OverviewHostLoad } from '@/shared/contracts/overview-alerts'

// Alerts are a glance: a source slower than this is left out of this round rather than holding the others.
const sourceTimeoutMs = 2500
// The Health page calls the CPU busy from the same window.
const cpuAverageSamples = 10

const settle = async <T>(source: string, read: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
  try {
    return await read(AbortSignal.timeout(sourceTimeoutMs))
  } catch (error) {
    // eslint-disable-next-line testing-library/no-debugging-utils -- the logger's debug level, not Testing Library
    logger.debug('overview_alerts.source_unavailable', {
      source,
      errorName: error instanceof Error ? error.name : 'UnknownError'
    })
    return null
  }
}

const hostLoad = (): OverviewHostLoad | null => {
  try {
    const stats = getSystemStats()
    const recent = stats.cpuHistory.slice(-cpuAverageSamples).map(([, percent]) => percent)
    return {
      cpuPercent: recent.length > 0 ? recent.reduce((sum, percent) => sum + percent, 0) / recent.length : null,
      memoryUsedBytes: stats.totalMemoryBytes - stats.availableMemoryBytes,
      memoryTotalBytes: stats.totalMemoryBytes
    }
  } catch {
    return null
  }
}

const newestFirst = (jobs: readonly BackupJob[]) =>
  [...jobs].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))

/** Running jobs and the newest one: all the Overview needs from what may be a long history. */
const relevantBackupJobs = (jobs: readonly BackupJob[]) => {
  const [newest, ...rest] = newestFirst(jobs)
  return newest ? [newest, ...rest.filter(isActiveBackupJob)] : []
}

const isEngineMissing = async () => {
  const docker = (await loadFeatureFlags())?.features.find(({ key }) => key === 'feature.docker')
  return docker?.enabled === true && !docker.supported
}

/** Reads every alert source at once, each with its own deadline, for an administrator's Overview. */
export const loadOverviewAlertInputs = async (): Promise<OverviewAlertInputs> => {
  await requireAdmin('api')
  const [resources, health, engineMissing, backupJobs, aiBillingIssues, egressGateways] = await Promise.all([
    settle('resources', signal => orchestratorDiagnosticsClient.getSystemResources(signal)),
    settle('health', signal => orchestratorDiagnosticsClient.healthSummary(signal)),
    isEngineMissing(),
    settle('backups', signal => orchestratorBackupsClient.listJobs(signal)),
    settle('ai_billing', signal => readAiProviderBillingIssues(signal)),
    settle('egress_gateways', async signal => {
      if (!isFeatureEffective(await loadFeatureFlags(), 'feature.egress-gateways')) return null
      const { availability, gateways } = await orchestratorEgressGatewaysClient.list(signal)
      return availability.available ? gateways.map(({ id, name, state }) => ({ id, name, state })) : null
    })
  ])
  return {
    collectedAt: new Date().toISOString(),
    host: hostLoad(),
    dockerFreeBytes: resources?.dockerRootAvailableBytes ?? null,
    health: health?.services ?? null,
    engineMissing,
    backupJobs: backupJobs && relevantBackupJobs(backupJobs),
    aiBillingIssues,
    egressGateways
  }
}
