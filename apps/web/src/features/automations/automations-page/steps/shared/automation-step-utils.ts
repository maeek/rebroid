import { createContext, useMemo } from 'react'
import { actionInputBinding, fieldText } from '@rebroid/core/automation/command-registry'
import { useTranslations } from 'next-intl'
import { useCatalogLabel } from '@/i18n/catalog'
import { stepMessage } from '@/i18n/named-failure-values'
import { automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { summarizeActionInput } from '../../actions/action-registry'
import { conditionOperatorLabel, needsCompareValue, valueRefLabel } from '../value-ref/automation-value-ref-utils'
import { workflowInputKey } from '../value-ref/workflow-input-key'
import type { AutomationActionTranslator } from '../../actions/automation-action-definition'
import type { AutomationStepForm } from '../../editor/step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationConditionExpression, AutomationValueRef } from '@rebroid/core/automation/definition'

export type CatalogLabelFn = ReturnType<typeof useCatalogLabel>
export type StepsTranslator = ReturnType<typeof useTranslations<'automationSteps'>>

/** Translators the pure step helpers need, from `useStepText()`. */
export type StepText = { t: StepsTranslator; tActions: AutomationActionTranslator; label: CatalogLabelFn }

export const parseStepInput = (step: AutomationStepForm): Record<string, unknown> => {
  if (step.kind !== 'action') return {}
  try {
    const parsed: unknown = JSON.parse(step.withJson || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** What a step is called in lists of steps, which know a For each by its own name. */
const usesOf = (step: AutomationStepForm) => {
  if (step.kind === 'action') return step.uses
  return step.kind === 'repeat' && step.mode === 'forEach' ? 'flow.forEach' : `flow.${step.kind}`
}

/** What the step does, whatever somebody called it. */
const stepType = (
  step: AutomationStepForm,
  command: AutomationCommand | undefined,
  name: (uses: string) => string | null
) => {
  const uses = usesOf(step)
  return name(uses) ?? automationActionPresentation[uses]?.[1] ?? (command?.label || uses)
}

export const stepTitle = (
  step: AutomationStepForm,
  command?: AutomationCommand,
  name: (uses: string) => string | null = () => null
) => step.name?.trim() || stepType(step, command, name)

const compareLabel = ({ t }: StepText, value: AutomationValueRef) =>
  value.source === 'literal' ? (JSON.stringify(value.value) ?? t('summary.unsetValue')) : valueRefLabel(value, [])

const summarizeCondition = (text: StepText, expression: AutomationConditionExpression, prefix: 'if' | 'while') => {
  const { t, label } = text
  const rules = expression.groups.flatMap(group => group.conditions)
  const first = rules[0]
  if (!first) return t('summary.noRules')
  const value = compareLabel(text, first.value)
  const operator = conditionOperatorLabel(label, first.operator)
  let rule = t('summary.rule', { value, operator })
  if (needsCompareValue(first.operator)) {
    const compare = first.compare ? compareLabel(text, first.compare) : t('summary.unsetCompare')
    rule = t('summary.ruleWithCompare', { value, operator, compare })
  }
  const condition = t(prefix === 'if' ? 'summary.if' : 'summary.while', { rule })
  if (rules.length === 1) return condition
  return t('summary.moreRules', { condition, count: rules.length - 1 })
}

/** What a block takes from the workflow: an input, or what an earlier step found or made. */
const valueSummary = (
  { t }: StepText,
  value: AutomationValueRef,
  names: ReadonlyMap<string, string>,
  what: 'machine' | 'list'
) => {
  if (value.source === 'input') return t('summary.usesInput', { key: value.key })
  if (value.source !== 'stepOutput') return valueRefLabel(value, [])
  return t(what === 'machine' ? 'summary.machineFrom' : 'summary.listFrom', {
    step: names.get(value.stepId) ?? value.stepId
  })
}

/** A text with values in it reads as it is written, such as `nightly-{run.date}`. */
const withWrittenTexts = (input: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(input).map(([key, value]) => [key, fieldText(value) ?? value]))

/** What a step takes from another: the entry of a loop, or a result. */
export const outputWords = (t: StepsTranslator, output: string) =>
  output === 'item' ? t('summary.currentEntry') : output.replace(/^item\./, '')

const stepSummary = (text: StepText, step: AutomationStepForm, names: ReadonlyMap<string, string>) => {
  const { t, tActions } = text
  if (step.kind === 'condition') return summarizeCondition(text, step.condition, 'if')
  if (step.kind === 'switch') return t('summary.match', { value: compareLabel(text, step.value) })
  if (step.kind === 'machines') {
    if (!Array.isArray(step.on)) return valueSummary(text, step.on, names, 'machine')
    return step.on.length === 1 && step.on[0].label
      ? step.on[0].label
      : t('summary.machines', { count: step.on.length })
  }
  if (step.kind === 'always') return t('summary.always')
  if (step.kind === 'repeat' && step.mode === 'forEach') {
    const items = step.forEach?.items ?? []
    const list = Array.isArray(items)
      ? t('summary.entries', { count: items.length })
      : valueSummary(text, items, names, 'list')
    const { where, skip, limit } = step.forEach ?? {}
    return [
      list,
      where?.length ? t('summary.filtered') : null,
      skip ? t('summary.skips', { count: skip }) : null,
      limit ? t('summary.atMost', { count: limit }) : null
    ]
      .filter(Boolean)
      .join(' · ')
  }
  if (step.kind === 'repeat') {
    return step.mode === 'count'
      ? t('summary.times', { count: step.count })
      : t('summary.whileUpTo', { condition: summarizeCondition(text, step.while, 'while'), count: step.maxIterations })
  }
  if (step.kind === 'ref') {
    return t('summary.goBack', { target: step.target || t('summary.noTarget'), count: step.maxJumps })
  }
  const input = parseStepInput(step)
  for (const value of Object.values(input)) {
    const key = workflowInputKey(value)
    if (key) return t('summary.usesInput', { key })
    const reference = actionInputBinding(value)
    if (reference)
      return t('summary.usesOutput', {
        step: names.get(reference.stepId) ?? reference.stepId,
        output: outputWords(t, reference.outputKey)
      })
  }
  return summarizeActionInput(tActions, step.uses, withWrittenTexts(input))
}

/** What people call each step of the open workflow, by its ID. */
export const StepNamesContext = createContext<ReadonlyMap<string, string>>(new Map())

/** Step titles and summaries in the active language. */
export const useStepText = () => {
  const tAll = useTranslations()
  const t = useTranslations('automationSteps')
  const tActions = useTranslations('automationActions')
  const label = useCatalogLabel()
  return useMemo(() => {
    const text: StepText = { t, tActions, label }
    const name = (uses: string) => stepMessage(tAll, uses)
    return {
      ...text,
      title: (step: AutomationStepForm, command?: AutomationCommand) => stepTitle(step, command, name),
      type: (step: AutomationStepForm, command?: AutomationCommand) => stepType(step, command, name),
      summary: (step: AutomationStepForm, names: ReadonlyMap<string, string> = new Map()) =>
        stepSummary(text, step, names)
    }
  }, [label, t, tActions, tAll])
}
