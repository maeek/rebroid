import type { ComponentType } from 'react'
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconBug,
  IconCameraPlus,
  IconCheck,
  IconClick,
  IconClock,
  IconDeviceMobile,
  IconFile,
  IconFileCheck,
  IconFileExport,
  IconFileImport,
  IconFiles,
  IconKeyboard,
  IconMessage,
  IconMouse,
  IconNetwork,
  IconPlayerPause,
  IconPlayerPlay,
  IconPower,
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

function AutomationCommandIcon({ uses, className }: { uses: string; className?: string }) {
  const Icon = commandIcons[getAutomationActionDefinition(uses).iconKey]
  return <Icon className={className} />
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
  if (step.kind === 'ref') return <IconArrowBackUp className={className} />
  return <IconRoute className={className} />
}
