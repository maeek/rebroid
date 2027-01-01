'use client'

import { tellMeOf, withTellMe, type TellMe } from '@rebroid/core/automation/end-settings'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ResourcePicker } from '@/shared/ui/resource-picker/resource-picker'
import { isBinding } from '@/shared/ui/resource-picker/use-workflow-resources'
import { useFieldFocus } from '../steps/inspector/use-field-focus'
import { WORKFLOW_START_KEY } from '../steps/shared/automation-step-selection'
import { useWorkflowSettings } from '../steps/shared/workflow-settings-context'

/** Stands for this setting where the list of what is left to do leads to it. */
export const tellMeField = 'tell-me'

const choices = ['never', 'failed', 'always'] as const satisfies readonly TellMe['when'][]

/** Whether the workflow sends a message when it ends, and where to. Written as the last step that always runs. */
export function TellMeSetting() {
  const t = useTranslations('automationSteps.tellMe')
  const { definition, edit } = useWorkflowSettings()
  useFieldFocus(WORKFLOW_START_KEY)
  if (!definition) return null
  const { when, destination } = tellMeOf(definition)
  if (when === 'custom')
    return (
      <div className='grid gap-1 text-sm'>
        <p className='font-medium'>{t('title')}</p>
        <p className='text-pretty text-foreground-muted'>{t('custom')}</p>
      </div>
    )
  const change = (next: Partial<TellMe>) =>
    edit(current => {
      const now = tellMeOf(current)
      const chosen = next.when ?? now.when
      // A text belongs to when it is sent, so another moment gets its own.
      const text = chosen === 'failed' || chosen === 'always' ? t(`text.${chosen}`) : undefined
      return withTellMe(current, {
        destination: now.destination,
        ...next,
        when: chosen,
        ...(chosen !== now.when && { text })
      })
    })
  return (
    <div
      className='grid gap-4'
      data-step-field={tellMeField}
    >
      <FormField
        label={t('title')}
        layout='vertical'
      >
        <SegmentedControl
          aria-label={t('title')}
          value={when}
          options={choices.map(value => ({ value, label: t(`choice.${value}`) }))}
          onValueChange={next => change({ when: next })}
        />
      </FormField>
      {when === 'never' ? null : (
        <FormField
          label={t('destination')}
          layout='vertical'
          hint={t('textHint')}
        >
          <ResourcePicker
            kind='alert-destination'
            value={destination}
            fromWorkflow={[]}
            onChange={next => {
              if (!isBinding(next)) change({ destination: next })
            }}
          />
        </FormField>
      )}
    </div>
  )
}
