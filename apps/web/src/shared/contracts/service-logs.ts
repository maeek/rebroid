import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type ServiceLogs = OrchestratorApiSchemas['ServiceLogsDto']
export type ServiceLogSource = OrchestratorApiSchemas['ServiceLogSourceDto']
export type ServiceLogEntry = OrchestratorApiSchemas['ServiceLogEntryDto']
export type ServiceLogComponent = ServiceLogSource['component']
