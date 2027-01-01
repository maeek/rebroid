import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import type { SaveAutomationTriggerInput } from '@/shared/contracts/automation'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/** The machine a schedule request names. Undefined when it leaves the saved one. */
export const scheduleTarget = ({
  target,
  targetDeviceId
}: Pick<SaveAutomationTriggerInput, 'target' | 'targetDeviceId'>): WorkflowTargetRef | undefined =>
  target ?? (targetDeviceId === undefined ? undefined : { kind: 'device', id: targetDeviceId })

/**
 * For a check before something starts a workflow on this machine. The console sets up none that runs without a machine
 * yet, so a schedule or a listener without one is refused, and not run unchecked.
 */
export const requireTarget = (target: WorkflowTargetRef | undefined): WorkflowTargetRef => {
  if (target) return target
  throw new PublicActionError('The console cannot start workflows without a machine yet.', { code: 'validation' })
}
