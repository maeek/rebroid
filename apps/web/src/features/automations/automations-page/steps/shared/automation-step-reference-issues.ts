import {
  acceptsWorkflowInput,
  actionInputBinding,
  actionInputBindingType
} from '@rebroid/core/automation/command-registry'
import { controlStepOutputs, unaryOperators } from '@rebroid/core/automation/metadata'
import { visitStepScopes } from '../tree/automation-step-tree'
import { workflowInputKey } from '../value-ref/workflow-input-key'
import { parseStepInput } from './automation-step-utils'
import type { AutomationStepForm } from '../../editor/builder-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type {
  AutomationConditionExpression,
  AutomationValueRef,
  AutomationValueType,
  WorkflowInputDeclaration
} from '@rebroid/core/automation/definition'

/** Which field holds a broken reference; the UI words it. */
export type StepReferenceIssueField =
  | { kind: 'source'; key: string }
  | { kind: 'switchValue' }
  | { kind: 'ruleValue' | 'ruleComparison'; group: number; rule: number }

/** Why the reference is broken; the UI words it. */
export type StepReferenceIssueReason =
  | { kind: 'unavailable' }
  | { kind: 'singleInput' }
  | { kind: 'missingInput' }
  | { kind: 'wrongInputType'; type: string }

type StepReferenceIssue = { field: StepReferenceIssueField; reference: string; reason: StepReferenceIssueReason }

export type StepReferenceIssues = {
  step: AutomationStepForm
  id: string
  ancestors: string[]
  issues: StepReferenceIssue[]
}

export const collectStepReferenceIssues = (
  steps: AutomationStepForm[],
  commands?: readonly AutomationCommand[],
  inputs: readonly WorkflowInputDeclaration[] = []
) => {
  const commandByUses = new Map(commands?.map(command => [command.uses, command]))
  const declarations = new Map(inputs.map(input => [input.key, input.type]))
  const affected = new Map<string, StepReferenceIssues>()
  visitStepScopes(steps, (step, id, scope, ancestors) => {
    const issues: StepReferenceIssue[] = []
    const check = (
      field: StepReferenceIssueField,
      reference: AutomationValueRef | undefined,
      expectedType?: AutomationValueType
    ) => {
      if (reference?.source !== 'stepOutput') return
      const stepId = reference.stepId.trim()
      const outputKey = reference.outputKey.trim()
      const source = scope.get(stepId)
      const outputs =
        source?.kind === 'action'
          ? commandByUses.get(source.uses)?.outputs
          : source && controlStepOutputs[`flow.${source.kind}`]
      const matchesOutput =
        !outputs || outputs.some(output => output.key === outputKey && (!expectedType || output.type === expectedType))
      if (stepId && outputKey && (!source || !matchesOutput)) {
        issues.push({ field, reference: `${stepId}.${outputKey}`, reason: { kind: 'unavailable' } })
      }
    }
    const checkExpression = (expression: AutomationConditionExpression) => {
      expression.groups.forEach((group, groupIndex) => {
        group.conditions.forEach((rule, index) => {
          const position = { group: groupIndex + 1, rule: index + 1 }
          check({ kind: 'ruleValue', ...position }, rule.value)
          if (!unaryOperators.has(rule.operator)) check({ kind: 'ruleComparison', ...position }, rule.compare)
        })
      })
    }

    switch (step.kind) {
      case 'action': {
        const properties = commandByUses.get(step.uses)?.inputSchema.properties
        for (const [key, input] of Object.entries(parseStepInput(step))) {
          const property: unknown =
            properties && typeof properties === 'object' ? Reflect.get(properties, key) : undefined
          const field: StepReferenceIssueField = { kind: 'source', key }
          const fieldType = actionInputBindingType(step.uses, key, property)
          if (typeof input === 'object' && input !== null && Object.hasOwn(input, '$input')) {
            const name = workflowInputKey(input)
            const type = name && declarations.get(name)
            if (!name || Object.keys(input).length !== 1) {
              issues.push({ field, reference: '$input', reason: { kind: 'singleInput' } })
            } else if (!type) {
              issues.push({ field, reference: name, reason: { kind: 'missingInput' } })
            } else if (fieldType !== 'string' || !acceptsWorkflowInput(step.uses, key, type)) {
              issues.push({ field, reference: name, reason: { kind: 'wrongInputType', type } })
            }
          } else {
            check(field, actionInputBinding(input), fieldType)
          }
        }
        break
      }
      case 'condition':
        checkExpression(step.condition)
        break
      case 'switch':
        check({ kind: 'switchValue' }, step.value)
        break
      case 'repeat':
        if (step.mode === 'while') checkExpression(step.while)
        break
    }

    if (issues.length) affected.set(step.clientKey, { step, id, ancestors, issues })
  })
  return affected
}
