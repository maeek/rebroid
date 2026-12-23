import type { ServiceName } from '@rebroid/core/capabilities/index'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type ServiceLogComponent = 'rebroid' | ServiceName
export type ServiceLogSource = Omit<OrchestratorApiSchemas['ServiceLogSourceDto'], 'component'> & {
  component: ServiceLogComponent
}
export type ServiceLogs = Omit<OrchestratorApiSchemas['ServiceLogsDto'], 'sources'> & { sources: ServiceLogSource[] }
export type ServiceLogEntry = OrchestratorApiSchemas['ServiceLogEntryDto']
