'use client'

import { useTranslations } from 'next-intl'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useActionGroupLabel } from '@/i18n/catalog'
import { automationActionGroups, automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { useOfferedCommands, useStepCatalogLabel, useStepDescription } from '../shared/workflow-machine-type'
import type { CatalogLabelFn, StepsTranslator } from '../shared/automation-step-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'

export function AutomationActionPicker({
  commands,
  includeBlocks = false,
  inline = false,
  value,
  onChange,
  ...attributes
}: {
  commands: AutomationCommand[]
  includeBlocks?: boolean
  inline?: boolean
  value: string
  onChange: (uses: string) => void
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  'aria-label'?: string
}) {
  const t = useTranslations('automationSteps')
  const label = useStepCatalogLabel()
  const describe = useStepDescription()
  const groupLabel = useActionGroupLabel()
  const offered = useOfferedCommands(commands)
  // A step that does not work on the type keeps its own name while it is the chosen one.
  const listed = commands.filter(command => offered.includes(command) || command.uses === value)
  const actions = listed.map(command => {
    const [group, englishLabel, keywords] = automationActionPresentation[command.uses] ?? [
      'Device & apps' as const,
      command.label || command.uses
    ]
    const translated = label('action', command.uses, englishLabel)
    return {
      value: command.uses,
      label: translated,
      description: describe(command),
      group,
      keywords: [command.uses, command.label, englishLabel, keywords ?? '']
    }
  })
  const options = includeBlocks ? [...actions, ...blockOptions({ t, label })] : actions
  return (
    <SingleSelectCombobox
      {...attributes}
      value={value}
      onValueChange={onChange}
      inline={inline}
      placeholder={includeBlocks ? t('picker.searchSteps') : t('picker.searchActions')}
      options={options
        .toSorted((left, right) => {
          const groupOrder = automationActionGroups.indexOf(left.group) - automationActionGroups.indexOf(right.group)
          if (groupOrder) return groupOrder
          return Number(right.value === 'screen.swipe') - Number(left.value === 'screen.swipe')
        })
        .map(option => ({ ...option, group: groupLabel(option.group) }))}
    />
  )
}

export const workflowBlockChoices = ['condition', 'switch', 'repeat'] as const

const blockDefinitions = [
  { value: 'condition', label: 'Condition', keywords: ['if', 'branch'] },
  { value: 'switch', label: 'Switch', keywords: ['case', 'branch'] },
  { value: 'repeat', label: 'Repeat', keywords: ['loop', 'while'] }
] as const

/** The flow-control blocks, labelled in the active language. English labels stay searchable. */
export const blockOptions = ({ t, label }: { t: StepsTranslator; label: CatalogLabelFn }) =>
  blockDefinitions.map(block => ({
    value: block.value,
    label: label('action', `flow.${block.value}`, block.label),
    description: t(`blocks.${block.value}`),
    keywords: [...block.keywords, block.label],
    group: 'Flow control' as const
  }))
