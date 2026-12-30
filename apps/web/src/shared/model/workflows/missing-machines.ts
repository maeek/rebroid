import type { MissingMachines } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const unread = new Set<MissingMachines[WorkflowMachineType]>([
  'failed',
  'containerEngineAway',
  'containersUnidentified'
])

/** Whether the reason leaves open that there are machines, because they could not be read. */
export const isUnread = (reason: MissingMachines[WorkflowMachineType]) => unread.has(reason)

export const hasUnread = (missing: MissingMachines) => Object.values(missing).some(isUnread)
