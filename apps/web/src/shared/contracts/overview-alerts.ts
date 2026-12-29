import type { AiProviderBillingIssueEntry } from './ai-provider'
import type { Alert } from './alerts'
import type { BackupJob } from './backups'
import type { OrchestratorHealth } from './diagnostics'
import type { EgressGateway } from './egress-gateways'

/**
 * What an administrator's Overview checks for alerts. Each source is null when it could not be read in time,
 * so one slow or failing source never hides the others.
 */
export interface OverviewAlertInputs {
  collectedAt: string
  /** What Rebroid found on its hosts and in their containers. */
  openAlerts: Alert[] | null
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
