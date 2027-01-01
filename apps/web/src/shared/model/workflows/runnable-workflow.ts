import { fieldReference } from '@rebroid/core/automation/command-registry'
import {
  isWorkflowMachineType,
  machineTypeTargets,
  type WorkflowMachineType
} from '@rebroid/core/automation/machine-types'
import { managedKindTargets, type ManagedKind } from '@rebroid/core/automation/management/action'
import { runTargetOutput } from '@rebroid/core/automation/metadata'
import { workflowTargetKinds, type WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'
import { isResourceInput } from '@rebroid/core/automation/workflow-inputs'
import type { RunnableInput, RunnableWorkflow } from '@/shared/contracts/workflow-resources'
import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

const runnableInput = (input: WorkflowInputDeclaration, saved: readonly string[]): RunnableInput[] => {
  const { key } = input
  const required = input.required && { required: true as const }
  switch (input.type) {
    case 'text':
      return [{ key, type: 'text', ...required, ...(input.default !== undefined && { default: input.default }) }]
    case 'secret':
      return [{ key, type: 'secret', ...required, ...(saved.includes(key) && { saved: true as const }) }]
    case 'resource':
      return [{ key, type: 'resource', kind: input.kind, ...required }]
    default:
      return []
  }
}

/** What a step has to give to a workflow with these inputs, of which some secrets are saved. */
export const runnableWorkflow = (
  inputs: readonly WorkflowInputDeclaration[] = [],
  saved: readonly string[] = []
): RunnableWorkflow => ({
  machineType: inputs.map(({ type }) => type).find(isWorkflowMachineType) ?? null,
  inputs: inputs.flatMap(input => runnableInput(input, saved))
})

/** Whether a run fails without a value from the step. An empty default is no value for it. */
export const needsValue = (input: RunnableInput) =>
  input.required === true && !(input.type === 'text' && input.default) && !(input.type === 'secret' && input.saved)

/** Why a step that runs a workflow cannot work, and the field of the step that it is about. */
export type WorkflowRunIssue = { field: string } & (
  | { why: 'noMachine' | 'otherMachine'; type: WorkflowMachineType }
  | { why: 'machineUnused' }
  | { why: 'inputMissing' | 'inputUnknown' | 'secretExposed'; key: string }
)

/** What is known about the place of the step. */
export type WorkflowRunPlace = {
  /** The machine that the step is on. */
  machineType: WorkflowMachineType | null
  /** The inputs of the workflow with the step. */
  inputs: readonly WorkflowInputDeclaration[]
  /** The kind of object that an earlier step gives. */
  outputKind: (stepId: string, outputKey: string) => ManagedKind | undefined
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The workflow that a step names itself. Undefined when it takes it from a value. */
export const workflowIdOf = ({ workflow }: Readonly<Record<string, unknown>>) =>
  isRecord(workflow) && typeof workflow.id === 'string' ? workflow.id : undefined

/** What kind of machine a value names. Undefined while only the run knows. */
const machineKindOf = (
  value: unknown,
  { machineType, inputs, outputKind }: WorkflowRunPlace
): WorkflowTargetKind | undefined => {
  if (!isRecord(value)) return undefined
  const picked = inputs.find(({ key }) => key === value.$input)
  if (picked) return isResourceInput(picked) ? managedKindTargets[picked.kind] : undefined
  const ref = fieldReference(value)
  if (!ref) return workflowTargetKinds.find(kind => kind === value.kind)
  if (ref.source === 'runContext')
    return ref.key === runTargetOutput.key && machineType ? machineTypeTargets[machineType] : undefined
  const kind = outputKind(ref.stepId, ref.outputKey)
  return kind && managedKindTargets[kind]
}

const machineIssue = (
  machine: unknown,
  { machineType }: RunnableWorkflow,
  place: WorkflowRunPlace
): WorkflowRunIssue[] => {
  const field = 'machine'
  if (machineType === null) return machine === undefined ? [] : [{ field, why: 'machineUnused' }]
  if (machine === undefined) return [{ field, why: 'noMachine', type: machineType }]
  const kind = machineKindOf(machine, place)
  return kind && kind !== machineTypeTargets[machineType] ? [{ field, why: 'otherMachine', type: machineType }] : []
}

/** What keeps a step from running this workflow, as far as both are known before the run. */
export const workflowRunIssues = (
  given: Readonly<Record<string, unknown>>,
  workflow: RunnableWorkflow,
  place: WorkflowRunPlace
): WorkflowRunIssue[] => {
  const values = isRecord(given.inputs) ? given.inputs : {}
  const secrets = new Set(place.inputs.filter(({ type }) => type === 'secret').map(({ key }) => key))
  const issue = (why: 'inputMissing' | 'inputUnknown' | 'secretExposed', key: string) => ({
    field: `inputs.${key}`,
    why,
    key
  })
  return [
    ...machineIssue(given.machine, workflow, place),
    ...workflow.inputs
      // An empty text takes the place of a default or a saved secret.
      .filter(input =>
        values[input.key] === undefined ? needsValue(input) : input.required && values[input.key] === ''
      )
      .map(({ key }) => issue('inputMissing', key)),
    ...Object.entries(values).flatMap(([key, value]) => {
      const input = workflow.inputs.find(other => other.key === key)
      if (!input) return [issue('inputUnknown', key)]
      const isSecret = isRecord(value) && typeof value.$input === 'string' && secrets.has(value.$input)
      return isSecret && input.type !== 'secret' ? [issue('secretExposed', key)] : []
    })
  ]
}
