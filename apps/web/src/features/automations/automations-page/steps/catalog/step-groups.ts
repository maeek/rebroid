import { isManagementStep } from '@rebroid/core/automation/management/action'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import {
  IconBox,
  IconBug,
  IconCameraPlus,
  IconCheck,
  IconClock,
  IconDeviceMobile,
  IconFiles,
  IconHandFinger,
  IconMouse,
  IconNetwork,
  IconPower,
  IconRoute,
  IconScreenshot,
  IconSparkles,
  IconTypography,
  type Icon
} from '@tabler/icons-react'
import { automationActionPresentation, type AutomationActionGroup } from '@/shared/model/workflow-action-presentation'
import type { AutomationStepForm } from '../../editor/step-form'

/** What kind of step it is. Steps that manage something in Rebroid are one kind here. */
export type StepGroup = AutomationActionGroup | 'Manage'

/** The drag payload a library item carries onto the canvas. */
export const STEP_DRAG_TYPE = 'application/x-rebroid-step'

export const stepGroupIcons: Record<AutomationActionGroup, Icon> = {
  'Touch & gestures': IconHandFinger,
  'Mouse & keyboard': IconMouse,
  'Text & clipboard': IconTypography,
  'Device & apps': IconDeviceMobile,
  Power: IconPower,
  Snapshots: IconCameraPlus,
  Container: IconBox,
  Timing: IconClock,
  'Flow control': IconRoute,
  Checks: IconCheck,
  Files: IconFiles,
  'Screen & vision': IconScreenshot,
  Network: IconNetwork,
  Debugging: IconBug,
  AI: IconSparkles
}

const machineGroups: readonly StepGroup[] = [
  'Touch & gestures',
  'Mouse & keyboard',
  'Text & clipboard',
  'Device & apps',
  'Power',
  'Snapshots',
  'Container'
]

/** The tile behind a step's icon, coloured by what kind of step it is. */
export const stepGroupToneClassName = (group: StepGroup) => {
  if (group === 'Flow control') return 'bg-info/12 text-info'
  if (group === 'Timing' || group === 'Checks') return 'bg-warning/12 text-warning'
  if (machineGroups.includes(group)) return 'bg-primary/12 text-primary'
  return 'bg-foreground/8 text-foreground-muted'
}

/** Whether the step is one that manages something in Rebroid, or runs another workflow. */
export const managesRebroid = (uses: string) => isManagementStep(uses) || uses === workflowRunUses

export const stepGroupForStep = (step: AutomationStepForm): StepGroup => {
  if (step.kind !== 'action') return 'Flow control'
  if (managesRebroid(step.uses)) return 'Manage'
  return automationActionPresentation[step.uses]?.[0] ?? 'Device & apps'
}
