import type { ExternalAdminSession } from '@rebroid/core/contracts/external-devices'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type ServiceHealth = OrchestratorApiSchemas['ServiceHealthDto']
export type OrchestratorHealth = OrchestratorApiSchemas['OrchestratorDiagnosticsDto']
export type DisplaySidecarSession = OrchestratorApiSchemas['DockerSidecarAdminSessionDto'] &
  Partial<Pick<ExternalAdminSession, 'provider' | 'deviceName'>>
export type DockerMetricsSnapshot = OrchestratorApiSchemas['DockerMetricsSnapshotDto']

export type ServiceContainer = { id: string; name: string }
export type ServiceContainers = Partial<
  Record<'orchestrator' | 'display' | 'externalAdb' | 'firewall' | 'ocr', ServiceContainer>
>
