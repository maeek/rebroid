'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { AutomationLiteralValueEditor } from '../editors/automation-literal-value-editor'
import {
  buildReferenceOptions,
  referenceOptionId,
  valueRefFromReferenceId,
  valueRefLabel
} from './automation-value-ref-utils'
import type { AutomationStepReferenceOption } from './automation-value-ref-constants'
import type { AutomationValueRef } from '@rebroid/core/automation/definition'

export function AutomationReferencePicker({
  id,
  label,
  value,
  stepOptions,
  onChange
}: {
  id: string
  label: string
  value: AutomationValueRef
  stepOptions: AutomationStepReferenceOption[]
  onChange: (value: AutomationValueRef) => void
}) {
  const t = useTranslations('automationSteps.reference')
  const groupLabels = { 'Run context': t('runContext'), 'Previous steps': t('previousSteps') }
  const references = buildReferenceOptions(stepOptions)
  const selectedId = value.source === 'literal' ? 'literal' : referenceOptionId(value)
  const options = [
    { value: 'literal', label: t('enterValue'), group: t('literal') },
    ...references.map(reference => ({
      value: reference.id,
      label: reference.label,
      group: groupLabels[reference.group],
      description: reference.type === 'unknown' ? undefined : reference.type
    }))
  ]
  if (!options.some(option => option.value === selectedId)) {
    options.push({
      value: selectedId,
      label: t('unavailable', { value: valueRefLabel(value, stepOptions) }),
      group: groupLabels['Previous steps']
    })
  }
  return (
    <div className='grid min-w-0 gap-3'>
      <FormField
        controlId={id}
        label={label}
        layout='vertical'
      >
        <SingleSelectCombobox
          options={options}
          value={selectedId}
          placeholder={t('placeholder')}
          onValueChange={nextId => {
            if (nextId === 'literal') {
              if (value.source !== 'literal') onChange({ source: 'literal', value: '' })
              return
            }
            if (references.some(option => option.id === nextId)) onChange(valueRefFromReferenceId(nextId, references))
          }}
        />
      </FormField>
      {value.source === 'literal' ? (
        <AutomationLiteralValueEditor
          id={`${id}-literal`}
          label={t('enteredValue')}
          value={value.value}
          onChange={literal => onChange({ source: 'literal', value: literal })}
        />
      ) : null}
    </div>
  )
}
