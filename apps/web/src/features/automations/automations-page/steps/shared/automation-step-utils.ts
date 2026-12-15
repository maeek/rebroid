import { useMemo } from 'react'
import { actionInputBinding } from '@rebroid/core/automation/command-registry'
import { useTranslations } from 'next-intl'
import { useCatalogLabel } from '@/i18n/catalog'
import { automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { summarizeActionInput } from '../../actions/action-registry'
import { conditionOperatorLabel, needsCompareValue, valueRefLabel } from '../value-ref/automation-value-ref-utils'
import { workflowInputKey } from '../value-ref/workflow-input-key'
import type { AutomationActionTranslator } from '../../actions/automation-action-definition'
import type { AutomationStepForm } from '../../editor/builder-utils'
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

const blockFallbacks = { condition: 'Condition', switch: 'Switch', repeat: 'Repeat', ref: 'Go back' } as const

export const stepTitle = (label: CatalogLabelFn, step: AutomationStepForm, command?: AutomationCommand) => {
  if (step.kind !== 'action') return label('action', `flow.${step.kind}`, blockFallbacks[step.kind])
  return label('action', step.uses, automationActionPresentation[step.uses]?.[1] ?? (command?.label || step.uses))
}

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

export const stepSummary = (text: StepText, step: AutomationStepForm) => {
  const { t, tActions } = text
  if (step.kind === 'condition') return summarizeCondition(text, step.condition, 'if')
  if (step.kind === 'switch') return t('summary.match', { value: compareLabel(text, step.value) })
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
    if (reference) return t('summary.usesOutput', { step: reference.stepId, output: reference.outputKey })
  }
  return summarizeActionInput(tActions, step.uses, input)
}

/** Step titles and summaries in the active language. */
export const useStepText = () => {
  const t = useTranslations('automationSteps')
  const tActions = useTranslations('automationActions')
  const label = useCatalogLabel()
  return useMemo(() => {
    const text: StepText = { t, tActions, label }
    return {
      ...text,
      title: (step: AutomationStepForm, command?: AutomationCommand) => stepTitle(label, step, command),
      summary: (step: AutomationStepForm) => stepSummary(text, step)
    }
  }, [label, t, tActions])
}
