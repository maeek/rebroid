import type { SystemResourceCapacity } from '@rebroid/core/contracts/system-resources'

export type { SystemResourceCapacity, SystemResources } from '@rebroid/core/contracts/system-resources'

/** Why a response that covers more than the container engine has no engine data. */
export type EngineUnavailableReason = NonNullable<SystemResourceCapacity['unavailable']>

export interface ResourceLimitBounds extends SystemResourceCapacity {
  maxMemoryMb: number | null
  maxCpuCpus: number | null
}
