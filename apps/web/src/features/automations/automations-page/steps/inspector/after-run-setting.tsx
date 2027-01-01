'use client'

import { afterRunOf, withAfterRun, type AfterRun } from '@rebroid/core/automation/end-settings'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { afterRunField } from '../../editor/problems/workflow-problems'
import { useWorkflowSettings } from '../shared/workflow-settings-context'

const choices = ['delete', 'delete-if-succeeded', 'keep'] as const satisfies readonly NonNullable<AfterRun>[]

/** What happens to what the step creates when the run ends. Written as steps in the block that always runs. */
export function AfterRunSetting({ stepId }: { stepId: string }) {
  const t = useTranslations('automationSteps.afterRun')
  const { definition, edit } = useWorkflowSettings()
  if (!definition) return null
  const setting = afterRunOf(definition, stepId)
  return (
    <div data-step-field={afterRunField}>
      {setting === 'custom' ? (
        <div className='grid gap-1 text-sm'>
          <p className='font-medium'>{t('title')}</p>
          <p className='text-pretty text-foreground-muted'>{t('custom')}</p>
        </div>
      ) : (
        <FormField
          label={t('title')}
          layout='vertical'
          hint={setting === null ? t('undecided') : t(`hint.${setting}`)}
        >
          <SegmentedControl<(typeof choices)[number] | ''>
            aria-label={t('title')}
            value={setting ?? ''}
            options={choices.map(value => ({ value, label: t(`choice.${value}`) }))}
            onValueChange={next => {
              if (next) edit(current => withAfterRun(current, stepId, next))
            }}
          />
        </FormField>
      )}
    </div>
  )
}
