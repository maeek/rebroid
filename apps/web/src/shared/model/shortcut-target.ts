import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

type ShortcutTarget = WorkflowShortcutInput['target']
type DeviceShortcutTarget = Extract<ShortcutTarget, { targetDeviceId: string }>

/** A device has a viewer and lists its own runs, which no other machine does. */
export const isDeviceShortcutTarget = (target: ShortcutTarget): target is DeviceShortcutTarget =>
  'targetDeviceId' in target

/** Null for a workflow that runs without a machine. */
export const shortcutTargetKind = (target: ShortcutTarget): WorkflowTargetKind | null => {
  if (isDeviceShortcutTarget(target)) return 'device'
  return target.kind === 'none' ? null : target.kind
}
