import type { DisplaySession } from '@rebroid/core/contracts/diagnostics'
import type { ExternalAdminSession } from '@rebroid/core/contracts/external-devices'

export type {
  DockerMetricsSnapshot,
  OrchestratorDiagnostics as OrchestratorHealth,
  ServiceHealth
} from '@rebroid/core/contracts/diagnostics'
export type DisplaySidecarSession = DisplaySession & Partial<Pick<ExternalAdminSession, 'provider' | 'deviceName'>>

export type ServiceContainer = { id: string; name: string }
export type ServiceContainers = Partial<
  Record<'orchestrator' | 'display' | 'externalAdb' | 'firewall' | 'ocr', ServiceContainer>
>
