import type { AiProviderBillingIssueEntry } from './ai-provider'
import type { BackupJob } from './backups'
import type { OrchestratorHealth } from './diagnostics'
import type { EgressGateway } from './egress-gateways'

/** Host load the Overview warns about. CPU is the recent average, so a single busy second does not alert. */
export interface OverviewHostLoad {
  cpuPercent: number | null
  memoryUsedBytes: number
  memoryTotalBytes: number
}

/**
 * What an administrator's Overview checks for alerts. Each source is null when it could not be read in time,
 * so one slow or failing source never hides the others.
 */
export interface OverviewAlertInputs {
  collectedAt: string
  host: OverviewHostLoad | null
  dockerFreeBytes: number | null
  health: OrchestratorHealth['services'] | null
  /** Docker is turned on, but the deployment has no container engine, which health then does not check. */
  engineMissing: boolean
  /** Running backups and the newest backup, newest first. */
  backupJobs: BackupJob[] | null
  aiBillingIssues: AiProviderBillingIssueEntry[] | null
  /** Null as well when egress gateways are turned off. */
  egressGateways: Pick<EgressGateway, 'id' | 'name' | 'state'>[] | null
}
