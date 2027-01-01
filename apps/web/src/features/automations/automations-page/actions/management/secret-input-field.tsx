'use client'

import { use } from 'react'
import { useTranslations } from 'next-intl'
import { WorkflowInputDeclarationsContext } from '../../steps/value-ref/automation-input-bindings'
import { BindableField } from '../../steps/value-ref/bindable-field'
import { workflowInputKey } from '../../steps/value-ref/workflow-input-key'
import { useFormState } from './form-context'
import { ChoiceControl } from './plain-fields'

/** A secret is never in the workflow, so the field only takes a secret input. */
export function SecretInputField({
  label,
  description,
  hint,
  required,
  value,
  onChange
}: {
  label: string
  description?: string
  /** What the field says while it is empty. */
  hint?: string
  required: boolean
  value: unknown
  onChange: (next: unknown) => void
}) {
  const t = useTranslations('managementSteps.form')
  const { stepOptions } = useFormState()
  const secrets = use(WorkflowInputDeclarationsContext).filter(({ type }) => type === 'secret')
  const isWritten = typeof value === 'string'
  return (
    <BindableField
      label={label}
      description={description}
      hint={workflowInputKey(value) ? undefined : (hint ?? t('secretHint'))}
      error={isWritten ? t('secretWritten') : undefined}
      required={required}
      value={value}
      type='string'
      accepts='secret'
      takesText={false}
      stepOptions={stepOptions}
      fallback={undefined}
      onChange={onChange}
    >
      {secrets.length > 0 ? (
        <ChoiceControl
          choices={secrets.map(({ key }) => ({ value: key, label: key }))}
          value={undefined}
          placeholder={t('chooseSecret')}
          onChange={key => onChange(key && { $input: key })}
        />
      ) : (
        <p className='text-sm text-foreground-muted'>{t('noSecrets')}</p>
      )}
    </BindableField>
  )
}
