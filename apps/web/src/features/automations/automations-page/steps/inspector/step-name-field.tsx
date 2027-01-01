'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import type { AutomationStepForm } from '../../editor/step-form'

const longestName = 120

/** What people call the step, and the ID that other steps and the YAML know it by. */
export function StepNameField({
  step,
  type,
  onChange
}: {
  step: AutomationStepForm
  /** What the step does, which is its name while it has none of its own. */
  type: string
  onChange: (step: AutomationStepForm) => void
}) {
  const t = useTranslations('automationSteps.inspector')
  const id = `${step.clientKey}-name`
  return (
    <FormField
      controlId={id}
      label={t('name')}
      layout='vertical'
      hint={t.rich('stepId', {
        id: step.id,
        code: chunks => <code className='font-mono [overflow-wrap:anywhere]'>{chunks}</code>
      })}
    >
      <Input
        id={id}
        maxLength={longestName}
        value={step.name ?? ''}
        placeholder={type}
        onChange={event => onChange({ ...step, name: event.target.value || undefined })}
      />
    </FormField>
  )
}
