import { createElement, type ComponentType } from 'react'
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconArrowsSplit2,
  IconBug,
  IconCameraPlus,
  IconCheck,
  IconClick,
  IconClock,
  IconDeviceMobile,
  IconDevices,
  IconFile,
  IconFileCheck,
  IconFileExport,
  IconFileImport,
  IconFiles,
  IconFlag,
  IconKeyboard,
  IconListDetails,
  IconMessage,
  IconMouse,
  IconNetwork,
  IconPlayerPause,
  IconPlayerPlay,
  IconPower,
  IconRepeat,
  IconRestore,
  IconRotateClockwise,
  IconRoute,
  IconSearch,
  IconScreenshot,
  IconShieldLock,
  IconSwipe,
  IconTerminal2,
  IconTrash,
  IconTypography,
  IconX
} from '@tabler/icons-react'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { getAutomationActionDefinition } from '../../actions/action-registry'
import { managementStepIcon } from './management-step-icons'
import type { AutomationActionIconKey } from '../../actions/automation-action-definition'
import type { AutomationStepForm } from '../../editor/step-form'

const commandIcons = {
  alert: IconAlertTriangle,
  camera: IconCameraPlus,
  check: IconCheck,
  click: IconClick,
  clock: IconClock,
  debug: IconBug,
  device: IconDeviceMobile,
  file: IconFile,
  'file-check': IconFileCheck,
  'file-export': IconFileExport,
  'file-import': IconFileImport,
  files: IconFiles,
  keyboard: IconKeyboard,
  message: IconMessage,
  mouse: IconMouse,
  network: IconNetwork,
  pause: IconPlayerPause,
  play: IconPlayerPlay,
  power: IconPower,
  restore: IconRestore,
  rotate: IconRotateClockwise,
  route: IconRoute,
  screenshot: IconScreenshot,
  search: IconSearch,
  shield: IconShieldLock,
  sparkles: GradientSparklesIcon,
  swipe: IconSwipe,
  terminal: IconTerminal2,
  text: IconTypography,
  trash: IconTrash,
  x: IconX
} satisfies Record<AutomationActionIconKey, ComponentType<{ className?: string }>>

/** The icon of each block that people can add, by its name in the picker. */
export const blockIcons = {
  condition: IconArrowsSplit2,
  switch: IconRoute,
  repeat: IconRepeat,
  forEach: IconListDetails,
  ref: IconArrowBackUp,
  machines: IconDevices,
  always: IconFlag
} as const

export function AutomationCommandIcon({ uses, className }: { uses: string; className?: string }) {
  return createElement(managementStepIcon(uses) ?? commandIcons[getAutomationActionDefinition(uses).iconKey], {
    className
  })
}

export function AutomationStepIcon({ step, className }: { step: AutomationStepForm; className?: string }) {
  if (step.kind === 'action') {
    return (
      <AutomationCommandIcon
        uses={step.uses}
        className={className}
      />
    )
  }
  const Icon = blockIcons[step.kind === 'repeat' && step.mode === 'forEach' ? 'forEach' : step.kind]
  return <Icon className={className} />
}
