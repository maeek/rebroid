import { useMemo } from 'react'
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
import { useTranslations } from 'next-intl'
import { useCatalogLabel } from '@/i18n/catalog'
import { automationActionGroups, automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { useOfferedCommands, useStepDescription } from '../shared/workflow-machine-type'
import { blockOptions } from './automation-action-picker'
import type { AutomationStepForm } from '../../editor/step-form'
import type { CatalogLabelFn, StepsTranslator } from '../shared/automation-step-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'

export type StepGroup = (typeof automationActionGroups)[number]

/** A step people can add: an action's `uses`, a block kind, or `ref` for Go back. */
export type StepPaletteItem = {
  choice: string
  label: string
  description: string
  keywords: string
  group: StepGroup
}

/** Translators the palette needs: the `automationSteps` namespace and catalog labels. */
export type StepPaletteText = { t: StepsTranslator; label: CatalogLabelFn }

/** The drag payload a library item carries onto the canvas. */
export const STEP_DRAG_TYPE = 'application/x-rebroid-step'

export const stepGroupIcons: Record<StepGroup, Icon> = {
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

export const stepGroupForStep = (step: AutomationStepForm): StepGroup =>
  step.kind === 'action' ? (automationActionPresentation[step.uses]?.[0] ?? 'Device & apps') : 'Flow control'

const goBackItem = ({ t, label }: StepPaletteText): StepPaletteItem => ({
  choice: 'ref',
  label: label('action', 'flow.ref', 'Go back'),
  description: t('blocks.goBack'),
  keywords: 'loop ref jump retry go back',
  group: 'Flow control'
})

const presentationOrder = Object.keys(automationActionPresentation)
const presentationRank = (uses: string) => {
  const rank = presentationOrder.indexOf(uses)
  return rank === -1 ? presentationOrder.length : rank
}

/**
 * Every step people can add, grouped in the catalog's order. Within a group the common steps come first: the blocks
 * lead Flow control, and actions follow the presentation table's order.
 */
const stepPaletteGroups = (
  commands: readonly AutomationCommand[],
  text: StepPaletteText,
  describe: (command: AutomationCommand) => string
) => {
  const { label } = text
  const items: StepPaletteItem[] = [
    ...blockOptions(text).map(option => ({
      choice: option.value,
      label: option.label,
      description: option.description,
      keywords: option.keywords.join(' '),
      group: option.group
    })),
    goBackItem(text),
    ...commands
      .toSorted((left, right) => presentationRank(left.uses) - presentationRank(right.uses))
      .map(command => {
        const [group, englishLabel, keywords] = automationActionPresentation[command.uses] ?? [
          'Device & apps' as const,
          command.label || command.uses
        ]
        return {
          choice: command.uses,
          label: label('action', command.uses, englishLabel),
          description: describe(command),
          keywords: `${command.uses} ${englishLabel} ${keywords ?? ''}`,
          group
        }
      })
  ]
  return automationActionGroups
    .map(group => ({ group, items: items.filter(item => item.group === group) }))
    .filter(entry => entry.items.length > 0)
}

/** `stepPaletteGroups` in the active language. */
export const useStepPaletteGroups = (commands: readonly AutomationCommand[]) => {
  const t = useTranslations('automationSteps')
  const label = useCatalogLabel()
  const describe = useStepDescription()
  const offered = useOfferedCommands(commands)
  return useMemo(() => stepPaletteGroups(offered, { t, label }, describe), [offered, label, t, describe])
}
