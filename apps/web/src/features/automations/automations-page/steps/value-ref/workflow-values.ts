'use client'

import { useContext, useMemo } from 'react'
import { textRunValues } from '@rebroid/core/automation/text-template'
import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { StepSurroundingsContext, WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { WorkflowInputDeclarationsContext } from './automation-input-bindings'
import type { AutomationStepReferenceOption } from './automation-value-ref-constants'
import type { AutomationValueType } from '@rebroid/core/automation/definition'

/** Which inputs of the workflow a field takes: none, texts, or secrets too. A password takes secrets alone. */
export type AcceptedInputs = 'none' | 'text' | 'text-and-secret' | 'secret'

/** Something the workflow knows when it runs, and the ways to put it into a field. */
export type WorkflowValue = {
  id: string
  label: string
  description?: string
  group: string
  secret?: true
  /** Fills the field as a whole. Null where only a text can show it. */
  binding: { $input: string } | { $ref: { source: 'stepOutput'; stepId: string; outputKey: string } } | null
  /** Shows it inside a text. Null for a secret, and for what is no text. */
  placeholder: string | null
}

const showable: readonly AutomationValueType[] = ['string', 'number', 'boolean']

export const inputId = (key: string) => JSON.stringify(['input', key])
export const outputId = (stepId: string, outputKey: string) => JSON.stringify(['step', stepId, outputKey])

const endValue = (key: string) =>
  key === 'run.failed' || key === 'run.outcome' || key === 'run.error' || key === 'run.leftBehind'

/** The names of the values of a run that exist at this place. */
export const useRunValues = () => {
  const { atEnd } = useContext(StepSurroundingsContext)
  const machineType = useContext(WorkflowMachineTypeContext)
  return useMemo(
    () =>
      [...textRunValues.keys()].filter(
        key => (atEnd || !endValue(key)) && (machineType !== null || !key.startsWith('target.'))
      ),
    [atEnd, machineType]
  )
}

/** What a field of a type can take from the workflow. */
export const useWorkflowValues = ({
  type,
  accepts,
  takesText,
  stepOptions
}: {
  type: 'string' | 'number' | 'boolean'
  accepts: AcceptedInputs
  /** Whether the field can be a text with values in it. */
  takesText: boolean
  stepOptions: readonly AutomationStepReferenceOption[]
}): WorkflowValue[] => {
  const t = useTranslations('managementSteps.value')
  const tBinding = useTranslations('automationSteps.binding')
  const declarations = useContext(WorkflowInputDeclarationsContext)
  const runValues = useRunValues()
  return useMemo(() => {
    const takesSecrets = accepts === 'text-and-secret' || accepts === 'secret'
    const takesTexts = accepts === 'text' || accepts === 'text-and-secret'
    const inputs = declarations
      .filter(item => (item.type === 'secret' ? takesSecrets : takesTexts))
      .map((item): WorkflowValue => {
        const secret = item.type === 'secret'
        return {
          id: inputId(item.key),
          label: item.key,
          description: secret ? tBinding('secret') : tBinding('text'),
          group: t('inputs'),
          ...(secret && { secret: true as const }),
          binding: { $input: item.key },
          placeholder: takesText && !secret ? `{inputs.${item.key}}` : null
        }
      })
    if (accepts === 'secret') return inputs
    const outputs = stepOptions.flatMap(step =>
      step.outputs.flatMap((output): WorkflowValue[] => {
        const fits = output.type === type
        // A text names a step between dots, so it cannot name one whose id has a dot.
        const shows = takesText && showable.includes(output.type) && !step.id.includes('.')
        if (!fits && !shows) return []
        return [
          {
            id: outputId(step.id, output.key),
            label: output.label,
            description: output.description || undefined,
            group: step.label === step.id ? step.id : `${step.label} · ${step.id}`,
            binding: fits ? { $ref: { source: 'stepOutput', stepId: step.id, outputKey: output.key } } : null,
            placeholder: shows ? `{steps.${step.id}.${output.key}}` : null
          }
        ]
      })
    )
    const run = takesText
      ? runValues.map((key): WorkflowValue => ({
          id: JSON.stringify(['run', key]),
          label: asDynamicTranslator(t)(`runValue.${key.replace('.', '_')}`),
          group: t('run'),
          binding: null,
          placeholder: `{${key}}`
        }))
      : []
    return [...inputs, ...outputs, ...run]
  }, [accepts, declarations, runValues, stepOptions, t, tBinding, takesText, type])
}
