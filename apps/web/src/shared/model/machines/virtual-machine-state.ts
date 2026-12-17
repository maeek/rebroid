import { isVirtualMachineOff } from './virtual-machine-power-actions'
import type { MachineStateTone } from './machine-state-tone'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

type MachineSummary = OrchestratorApiSchemas['MachineSummaryDto']

/** The id of a state's label, translated as `sharedUi.machineState.state.<id>`. */
type VirtualMachineStateKey = 'running' | 'paused' | 'stopped' | 'crashed' | 'suspended' | 'shuttingDown' | 'unknown'

/** The reasons a paused machine can show, translated as `sharedUi.machineState.reason.<id>`. */
const pausedReasons = [
  'user',
  'migration',
  'save',
  'dump',
  'io-error',
  'watchdog',
  'snapshot',
  'api-error',
  'postcopy',
  'postcopy-failed'
] as const satisfies readonly MachineSummary['stateReason'][]

type VirtualMachineReasonKey = (typeof pausedReasons)[number]

export type VirtualMachineState = {
  labelKey: VirtualMachineStateKey
  tone: MachineStateTone
  /** Set for a paused machine whose reason is worth showing. */
  reasonKey?: VirtualMachineReasonKey
  stale: boolean
}

const stateKeys: Record<MachineSummary['state'], VirtualMachineStateKey> = {
  running: 'running',
  blocked: 'running',
  paused: 'paused',
  'shutting-down': 'shuttingDown',
  shutoff: 'stopped',
  crashed: 'crashed',
  suspended: 'suspended',
  unknown: 'unknown'
}

const stateTones: Record<VirtualMachineStateKey, MachineStateTone> = {
  running: 'success',
  paused: 'warning',
  stopped: 'neutral',
  crashed: 'danger',
  suspended: 'warning',
  shuttingDown: 'info',
  unknown: 'neutral'
}

const isPausedReason = (reason: MachineSummary['stateReason']): reason is VirtualMachineReasonKey =>
  (pausedReasons as readonly string[]).includes(reason)

/**
 * The state a virtual machine shows. A shutdown the user asked for shows as "Shutting down" until the machine
 * stops. A machine on a stale host keeps its last state and is muted.
 */
export const virtualMachineState = (
  summary: Pick<MachineSummary, 'state' | 'stateReason'>,
  { inFlightShutdown = false, stale = false }: { inFlightShutdown?: boolean; stale?: boolean } = {}
): VirtualMachineState => {
  const labelKey = inFlightShutdown && !isVirtualMachineOff(summary.state) ? 'shuttingDown' : stateKeys[summary.state]
  const reasonKey = labelKey === 'paused' && isPausedReason(summary.stateReason) ? summary.stateReason : undefined
  return { labelKey, tone: stale ? 'muted' : stateTones[labelKey], reasonKey, stale }
}
