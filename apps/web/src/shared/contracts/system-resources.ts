import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type SystemResourceCapacity = OrchestratorApiSchemas['SystemResourceCapacityDto']

/** Why a response that covers more than the container engine has no engine data. */
export type EngineUnavailableReason = NonNullable<SystemResourceCapacity['unavailable']>

export interface ResourceLimitBounds extends SystemResourceCapacity {
  maxMemoryMb: number | null
  maxCpuCpus: number | null
}

export type SystemResources = Omit<OrchestratorApiSchemas['SystemResourcesDto'], 'containerStatsSampled'> & {
  containerStatsSampled?: number
}
