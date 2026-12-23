import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

type ShortcutTarget = WorkflowShortcutInput['target']
type DeviceShortcutTarget = Extract<ShortcutTarget, { targetDeviceId: string }>

/** A device has a viewer and lists its own runs, which no other machine does. */
export const isDeviceShortcutTarget = (target: ShortcutTarget): target is DeviceShortcutTarget =>
  'targetDeviceId' in target

export const shortcutTargetKind = (target: ShortcutTarget): WorkflowTargetKind =>
  isDeviceShortcutTarget(target) ? 'device' : target.kind
