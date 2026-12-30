import 'server-only'
import type { SaveAutomationTriggerInput } from '@/shared/contracts/automation'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/** The machine a schedule request names. Undefined when it leaves the saved one. */
export const scheduleTarget = ({
  target,
  targetDeviceId
}: Pick<SaveAutomationTriggerInput, 'target' | 'targetDeviceId'>): WorkflowTargetRef | undefined =>
  target ?? (targetDeviceId === undefined ? undefined : { kind: 'device', id: targetDeviceId })
