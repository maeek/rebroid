import { acceptsWorkflowInput, actionInputBindingType } from '@rebroid/core/automation/command-registry'
import { isMachineContextKey, isRunContextKey, runEndOutputs, unaryOperators } from '@rebroid/core/automation/metadata'
import { parseStepInput } from './automation-step-utils'
import { visitBindings, type StepBinding } from './step-bindings'
import { visitStepValues } from './step-values'
import type { AutomationStepForm } from '../../editor/step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type {
  AutomationConditionExpression,
  AutomationValueRef,
  AutomationValueType,
  WorkflowInputDeclaration
} from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { ManagementField } from '@rebroid/core/automation/management/action'

/** Which field holds a broken reference; the UI words it. */
export type StepReferenceIssueField =
  | { kind: 'source'; key: string }
  | { kind: 'switchValue' | 'machines' | 'list' }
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

const endKeys = new Set(runEndOutputs.map(({ key }) => key))

/** The field of a management step at a path. An entry of a list is the field of the list. */
const managementField = (command: WorkflowCommand | undefined, path: readonly string[]) => {
  let fields = command?.management?.fields
  let field: ManagementField | undefined
  for (const key of path) {
    if (/^\d+$/.test(key)) continue
    field = fields?.[key]
    fields = field?.type === 'object' ? field.fields : undefined
  }
  return field
}

export const collectStepReferenceIssues = (
  steps: AutomationStepForm[],
  commands?: readonly AutomationCommand[],
  inputs: readonly WorkflowInputDeclaration[] = [],
  /** Null for a workflow without a machine, which has no values of one. */
  machineType?: WorkflowMachineType | null
) => {
  const commandByUses = new Map(commands?.map(command => [command.uses, command]))
  const declarations = new Map(inputs.map(input => [input.key, input]))
  const affected = new Map<string, StepReferenceIssues>()
  visitStepValues(steps, commandByUses, (step, id, { values, ancestors, atEnd, blockType }) => {
    const issues: StepReferenceIssue[] = []
    const report = (field: StepReferenceIssueField, reference: string, reason: StepReferenceIssueReason) =>
      issues.push({ field, reference, reason })

    const check = (
      field: StepReferenceIssueField,
      reference: AutomationValueRef | undefined,
      expectedType?: AutomationValueType
    ) => {
      if (reference?.source === 'runContext') {
        const { key } = reference
        const onMachine = blockType !== undefined || machineType !== null
        const isThere = isRunContextKey(key) && (atEnd || !endKeys.has(key)) && (onMachine || !isMachineContextKey(key))
        if (!isThere) report(field, key, { kind: 'unavailable' })
        return
      }
      if (reference?.source === 'input') {
        if (!declarations.has(reference.key)) report(field, reference.key, { kind: 'missingInput' })
        return
      }
      if (reference?.source !== 'stepOutput') return
      const stepId = reference.stepId.trim()
      const outputKey = reference.outputKey.trim()
      if (!stepId || !outputKey) return
      const source = values.get(stepId)
      const matches =
        source &&
        (!source.outputs ||
          source.outputs.some(output => output.key === outputKey && (!expectedType || output.type === expectedType)))
      if (!matches) report(field, `${stepId}.${outputKey}`, { kind: 'unavailable' })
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

    /** Whether a field of the step takes the input with this name. */
    const checkInput = (field: StepReferenceIssueField, name: string, path: readonly string[], takes: FieldTakes) => {
      const declared = declarations.get(name)
      if (!declared) {
        report(field, name, { kind: 'missingInput' })
        return
      }
      const wrong = { kind: 'wrongInputType' as const, type: declared.type }
      const managed = takes.managed(path)
      if (managed?.type === 'resource') {
        if (declared.type !== 'resource' || declared.kind !== managed.kind) report(field, name, wrong)
        return
      }
      const isValue = declared.type === 'text' || declared.type === 'secret'
      if (takes.isManagement) {
        const fits = managed?.secret ? declared.type === 'secret' : declared.type === 'text'
        if (!fits) report(field, name, wrong)
        return
      }
      if (!isValue || takes.type(path) !== 'string' || !acceptsWorkflowInput(takes.uses, path[0], declared.type))
        report(field, name, wrong)
    }

    const checkBinding = (binding: StepBinding, path: string[], takes: FieldTakes) => {
      const field: StepReferenceIssueField = { kind: 'source', key: path.join('.') }
      switch (binding.kind) {
        case 'broken':
          report(field, binding.written, { kind: binding.written === '$input' ? 'singleInput' : 'unavailable' })
          break
        case 'input':
          checkInput(field, binding.key, path, takes)
          break
        case 'ref':
          check(field, binding.ref, takes.type(path))
          break
        case 'text':
          for (const { source, ref } of binding.placeholders) {
            if (!ref) report(field, source, { kind: 'unavailable' })
            else if (ref.source === 'input' && declarations.get(ref.key)?.type === 'secret')
              report(field, ref.key, { kind: 'wrongInputType', type: 'secret' })
            else check(field, ref)
          }
          break
      }
    }

    switch (step.kind) {
      case 'action': {
        const command: WorkflowCommand | undefined = commandByUses.get(step.uses)
        const properties = command?.inputSchema.properties
        const isManagement = command?.management !== undefined || step.uses === 'workflow.run'
        const takes: FieldTakes = {
          uses: step.uses,
          isManagement,
          managed: path => managementField(command, path),
          type: path => {
            if (isManagement || path.length !== 1) return undefined
            const property: unknown =
              properties && typeof properties === 'object' ? Reflect.get(properties, path[0]) : undefined
            return actionInputBindingType(step.uses, path[0], property)
          }
        }
        visitBindings(parseStepInput(step), (binding, path) => checkBinding(binding, path, takes))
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
        if (step.mode === 'forEach' && step.forEach && !Array.isArray(step.forEach.items))
          check({ kind: 'list' }, step.forEach.items, 'array')
        break
      case 'machines':
        if (!Array.isArray(step.on)) check({ kind: 'machines' }, step.on)
        break
    }

    if (issues.length) affected.set(step.clientKey, { step, id, ancestors, issues })
  })
  return affected
}

type FieldTakes = {
  uses: string
  isManagement: boolean
  managed: (path: readonly string[]) => ManagementField | undefined
  /** The type of value that a native step takes there. */
  type: (path: readonly string[]) => AutomationValueType | undefined
}
