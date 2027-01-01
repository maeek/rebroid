'use client'

import { type ChangeEvent, useContext, useState } from 'react'
import { renderText, textPlaceholders, type Placeholder } from '@rebroid/core/automation/text-template'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { getBff } from '@/lib/http/bff'
import { useLastRun } from '../run-status/workflow-last-run'
import { WorkflowInputDeclarationsContext } from './automation-input-bindings'
import type { AutomationStepReferenceOption } from './automation-value-ref-constants'
import type { AutomationRun } from '@/shared/contracts/automation'

/** The text as the field holds it: with values in it, or an ordinary one when none is left. */
export const textValue = (text: string) =>
  textPlaceholders(text).length > 0 ? { $text: text } : text.replaceAll('{{', '{')

/** An ordinary text as the start of one with values, where a brace has a meaning. */
export const asTemplate = (text: string) => text.replaceAll('{', '{{')

const day = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')
const clock = (date: Date) => [date.getHours(), date.getMinutes()].map(part => String(part).padStart(2, '0')).join(':')

const useLabels = (stepOptions: readonly AutomationStepReferenceOption[]) => {
  const t = useTranslations('managementSteps.value')
  return (placeholder: Placeholder) => {
    const { ref, source } = placeholder
    if (!ref) return source
    if (ref.source === 'input') return `‹${ref.key}›`
    if (ref.source === 'runContext') {
      const key = source.slice(1, -1).replace('.', '_')
      return `‹${asDynamicTranslator(t)(`runValue.${key}`)}›`
    }
    const step = stepOptions.find(({ id }) => id === ref.stepId)
    const output = step?.outputs.find(({ key }) => key === ref.outputKey)
    return output ? `‹${output.label}›` : source
  }
}

type Known = { at: Date; run?: AutomationRun }

function Result({
  text,
  known,
  stepOptions
}: {
  text: string
  known: Known
  stepOptions: readonly AutomationStepReferenceOption[]
}) {
  const t = useTranslations('managementSteps.value')
  const labels = useLabels(stepOptions)
  const declarations = useContext(WorkflowInputDeclarationsContext)
  const { at, run } = known
  const read = (placeholder: Placeholder): unknown => {
    const { ref } = placeholder
    if (ref?.source === 'runContext') {
      if (ref.key === 'run.date') return day(at)
      if (ref.key === 'run.time') return clock(at)
      if (ref.key === 'runId' && run) return run.id
    }
    if (ref?.source === 'input') {
      const declared = declarations.find(({ key }) => key === ref.key)
      if (declared?.type === 'text' && declared.default) return declared.default
    }
    if (ref?.source === 'stepOutput') {
      const value = run?.stepResults.findLast(({ stepId }) => stepId === ref.stepId)?.output?.[ref.outputKey]
      if (value !== undefined && value !== null) return value
    }
    return labels(placeholder)
  }
  return (
    <p className='text-xs text-foreground-muted [overflow-wrap:anywhere] touch:text-sm/5'>
      {t(run ? 'previewLast' : 'preview', { text: renderText(text, read) })}
    </p>
  )
}

function LastRunResult({
  workflowId,
  runId,
  now,
  ...props
}: {
  now: Date
  workflowId: string
  runId: string
  text: string
  stepOptions: readonly AutomationStepReferenceOption[]
}) {
  const { data: run } = useQuery({
    queryKey: ['workflow-editor-run-values', workflowId, runId],
    queryFn: ({ signal }) =>
      getBff<AutomationRun>(
        `/api/bff/automations/runs/${encodeURIComponent(runId)}?${new URLSearchParams({ workflow: workflowId })}`,
        signal
      ),
    staleTime: Infinity,
    retry: false
  })
  return (
    <Result
      {...props}
      known={run ? { at: new Date(run.createdAt), run } : { at: now }}
    />
  )
}

/** What a text becomes: with the values of the last run where there was one, and their names elsewhere. */
export function TextPreview(props: { text: string; stepOptions: readonly AutomationStepReferenceOption[] }) {
  const lastRun = useLastRun()
  const [now] = useState(() => new Date())
  return lastRun ? (
    <LastRunResult
      {...props}
      {...lastRun}
      now={now}
    />
  ) : (
    <Result
      {...props}
      known={{ at: now }}
    />
  )
}

/** A text with values, which are written between braces. */
export function TemplateInput({
  text,
  multiline,
  onChange,
  ...attributes
}: {
  text: string
  multiline: boolean
  onChange: (text: string) => void
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) {
  const shared = {
    ...attributes,
    value: text,
    autoCapitalize: 'none',
    autoCorrect: 'off',
    spellCheck: false,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value)
  }
  return multiline ? <Textarea {...shared} /> : <Input {...shared} />
}
