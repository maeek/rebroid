'use client'

import { useContext, useMemo } from 'react'
import { isMachineContextKey, runContextOutputs, runEndOutputs } from '@rebroid/core/automation/metadata'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { AutomationLiteralValueEditor } from '../editors/automation-literal-value-editor'
import { StepSurroundingsContext, WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { WorkflowInputDeclarationsContext } from './automation-input-bindings'
import { referenceOptionId, valueRefLabel } from './automation-value-ref-utils'
import type { AutomationReferenceOption, AutomationStepReferenceOption } from './automation-value-ref-constants'
import type { AutomationValueRef } from '@rebroid/core/automation/definition'

const option = (details: Omit<AutomationReferenceOption, 'id'>): AutomationReferenceOption => ({
  ...details,
  id: referenceOptionId(details.value)
})

/** Everything that a condition can look at where it is. */
const useReferenceOptions = (stepOptions: readonly AutomationStepReferenceOption[]) => {
  const t = useTranslations('managementSteps.value')
  const declarations = useContext(WorkflowInputDeclarationsContext)
  const { atEnd } = useContext(StepSurroundingsContext)
  const machineType = useContext(WorkflowMachineTypeContext)
  return useMemo(() => {
    const ofRun = [...runContextOutputs, ...(atEnd ? runEndOutputs : [])].filter(
      ({ key }) => machineType !== null || !isMachineContextKey(key)
    )
    return [
      // A secret is never compared, because the result would tell it.
      ...declarations
        .filter(({ type }) => type === 'text')
        .map(({ key }) => option({ label: key, group: 'inputs', value: { source: 'input', key } })),
      ...stepOptions.flatMap(step =>
        step.outputs.map(output =>
          option({
            label: `${step.label} > ${output.label}`,
            description: output.description || undefined,
            group: 'previousSteps',
            value: { source: 'stepOutput', stepId: step.id, outputKey: output.key }
          })
        )
      ),
      ...ofRun.map(({ key }) =>
        option({
          label: asDynamicTranslator(t)(`runValue.${key.replace('.', '_')}`),
          group: 'runContext',
          value: { source: 'runContext', key }
        })
      )
    ]
  }, [atEnd, declarations, machineType, stepOptions, t])
}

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
  const tValue = useTranslations('managementSteps.value')
  const groupLabels = {
    inputs: tValue('inputs'),
    previousSteps: t('previousSteps'),
    runContext: tValue('run')
  }
  const references = useReferenceOptions(stepOptions)
  const selectedId = referenceOptionId(value)
  const options = [
    { value: 'literal', label: t('enterValue'), group: t('literal') },
    ...references.map(reference => ({
      value: reference.id,
      label: reference.label,
      group: groupLabels[reference.group],
      description: reference.description
    }))
  ]
  if (!options.some(item => item.value === selectedId)) {
    options.push({
      value: selectedId,
      label: t('unavailable', { value: valueRefLabel(value, stepOptions) }),
      group: value.source === 'input' ? groupLabels.inputs : groupLabels.previousSteps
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
            const reference = references.find(item => item.id === nextId)
            if (reference) onChange(reference.value)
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
