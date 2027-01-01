import { afterRunOf } from '@rebroid/core/automation/end-settings'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { workflowIdOf, workflowRunIssues, type WorkflowRunIssue } from '@/shared/model/workflows/runnable-workflow'
import { missingValues } from '../../actions/management/step-summary'
import { parseStepInput } from '../../steps/shared/automation-step-utils'
import { visitSteps } from '../../steps/tree/automation-step-tree'
import { refusalsOf } from '../refused-steps'
import { unsupportedUseOf, type UnsupportedUse } from '../unsupported-steps'
import type { StepReferenceIssues } from '../../steps/shared/automation-step-reference-issues'
import type { AutomationStepForm } from '../step-form'
import type { RunnableWorkflow } from '@/shared/contracts/workflow-resources'
import type { StepUnavailable, WorkflowCommand, WorkflowStepProblem } from '@/shared/contracts/workflow-steps'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'
import type { PermissionId } from '@/shared/permissions/permissions'
import type { AutomationDefinition, WorkflowInputDeclaration } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

/** What is left to do before a workflow can be saved, or before it does what somebody wants. */
export type WorkflowProblem = {
  /** The client key of the step. Null for the workflow as a whole. */
  stepKey: string | null
  /** The field of the step, such as `recipe.name`. */
  field?: string
  kind: 'missing' | 'reference' | 'unsupported' | 'unavailable' | 'gone' | 'undecided'
  text: string
  blocksSave: boolean
}

/** A block that needs steps, a list or machines before it can run. */
export type EmptyPart = 'workflow' | 'steps' | 'then' | 'case' | 'cases' | 'machines' | 'list' | 'target'

/** The words of a problem, in the active language. */
export type ProblemWords = {
  missingField: (command: WorkflowCommand, field: string) => string
  missingPart: (part: EmptyPart) => string
  reference: (issue: StepReferenceIssues['issues'][number]) => string
  unsupported: (type: WorkflowMachineType | null, use: UnsupportedUse) => string
  refused: (permissions: readonly PermissionId[]) => string
  unavailable: (reason: StepUnavailable) => string
  gone: (label: string) => string
  undecided: () => string
  /** What a workflow does not get from the step that runs it. */
  run: (workflow: string, issue: WorkflowRunIssue) => string
  /** A value that a common job asks for, although the step could be saved without it. */
  question: (command: WorkflowCommand, field: string) => string
}

/** An object that a step names and that no longer exists. */
export type GoneObject = { stepKey: string; field: string; label: string }

const emptyPartsOf = (step: AutomationStepForm): EmptyPart[] => {
  switch (step.kind) {
    case 'condition':
      return step.thenSteps.length === 0 ? ['then'] : []
    case 'switch': {
      if (step.cases.length === 0) return ['cases']
      return step.cases.some(({ steps }) => steps.length === 0) ? ['case'] : []
    }
    case 'repeat': {
      const items = step.mode === 'forEach' ? step.forEach?.items : undefined
      const needsList = step.mode === 'forEach' && (!items || (Array.isArray(items) && items.length === 0))
      return [...(needsList ? (['list'] as const) : []), ...(step.steps.length === 0 ? (['steps'] as const) : [])]
    }
    case 'machines': {
      const needsMachines = Array.isArray(step.on) && step.on.length === 0
      return [
        ...(needsMachines ? (['machines'] as const) : []),
        ...(step.steps.length === 0 ? (['steps'] as const) : [])
      ]
    }
    case 'ref':
      return step.target ? [] : ['target']
    default:
      return []
  }
}

/** The fields that the settings of a block show its missing parts at. */
export const partFields: Partial<Record<EmptyPart, string>> = { machines: 'on', list: 'forEach', target: 'target' }

const isEmpty = (value: unknown) => value === undefined || value === null || value === ''

type Input = {
  steps: AutomationStepForm[]
  /** The type of machine of the workflow, or null when it runs without one. */
  type: WorkflowMachineType | null
  /** The workflow as it would be saved, or null while it cannot be. */
  definition: AutomationDefinition | null
  commandByUses: ReadonlyMap<string, WorkflowCommand>
  refused: readonly RefusedStep[]
  referenceIssues: ReadonlyMap<string, StepReferenceIssues>
  /** What the server found in the same workflow. */
  checked?: readonly WorkflowStepProblem[]
  gone?: readonly GoneObject[]
  /** The inputs of the workflow. */
  inputs?: readonly WorkflowInputDeclaration[]
  /** The workflows that a step can run, by their ID. */
  runnable?: ReadonlyMap<string, { name: string; runs: RunnableWorkflow }>
  /** What the common job that the workflow began with still asks. */
  questions?: readonly { stepId: string; field: string }[]
}

/** Everything that is left to do, in the order of the steps. */
export const collectWorkflowProblems = (
  {
    steps,
    type,
    definition,
    commandByUses,
    refused,
    referenceIssues,
    checked = [],
    gone = [],
    inputs = [],
    runnable,
    questions = []
  }: Input,
  words: ProblemWords
): WorkflowProblem[] => {
  const usesById = new Map<string, string>()
  visitSteps(steps, (step, id) => {
    if (step.kind === 'action') usesById.set(id, step.uses)
  })
  const outputKind = (stepId: string, outputKey: string) =>
    commandByUses.get(usesById.get(stepId) ?? '')?.outputs.find(({ key }) => key === outputKey)?.kind
  const problems: WorkflowProblem[] = checked
    .filter(({ stepId }) => stepId === null)
    .map(({ message }) => ({ stepKey: null, kind: 'unavailable', text: message, blocksSave: true }))
  if (steps.length === 0)
    problems.push({ stepKey: null, kind: 'missing', text: words.missingPart('workflow'), blocksSave: true })
  visitSteps(steps, (step, id, block) => {
    const at = { stepKey: step.clientKey }
    const add = (problem: Omit<WorkflowProblem, 'stepKey'>) => problems.push({ ...at, ...problem })
    for (const part of emptyPartsOf(step))
      add({ kind: 'missing', field: partFields[part], text: words.missingPart(part), blocksSave: true })
    for (const issue of referenceIssues.get(step.clientKey)?.issues ?? [])
      add({
        kind: 'reference',
        field: issue.field.kind === 'source' ? issue.field.key : undefined,
        text: words.reference(issue),
        blocksSave: true
      })
    if (step.kind === 'action') {
      const command = commandByUses.get(step.uses)
      const on = block ? block.machineType : type
      const unsupported = unsupportedUseOf(on, step, command)
      if (unsupported) add({ kind: 'unsupported', text: words.unsupported(on, unsupported), blocksSave: true })
      const refusals = unsupported ? [] : refusalsOf(on, step, refused)
      for (const { missing } of refusals) add({ kind: 'unavailable', text: words.refused(missing), blocksSave: true })
      if (command?.unavailable && !unsupported && refusals.length === 0)
        add({ kind: 'unavailable', text: words.unavailable(command.unavailable), blocksSave: true })
      const missing = command ? missingValues(step, command).map(({ field }) => field) : []
      if (command)
        for (const field of missing)
          add({ kind: 'missing', field, text: words.missingField(command, field), blocksSave: true })
      const input = parseStepInput(step)
      const other = step.uses === workflowRunUses ? runnable?.get(workflowIdOf(input) ?? '') : undefined
      if (other)
        for (const issue of workflowRunIssues(input, other.runs, { machineType: on, inputs, outputKind }))
          add({
            kind: issue.why === 'noMachine' || issue.why === 'inputMissing' ? 'missing' : 'unsupported',
            field: issue.field,
            text: words.run(other.name, issue),
            blocksSave: true
          })
      for (const { stepId, field } of questions)
        if (command && stepId === id && !missing.includes(field) && isEmpty(input[field]))
          add({ kind: 'missing', field, text: words.question(command, field), blocksSave: false })
      if (definition && command?.management?.creates?.undo && afterRunOf(definition, id) === null)
        add({ kind: 'undecided', field: afterRunField, text: words.undecided(), blocksSave: false })
    }
    for (const { field, label } of gone.filter(({ stepKey }) => stepKey === step.clientKey))
      add({ kind: 'gone', field, text: words.gone(label), blocksSave: false })
    const known = problems.some(problem => problem.stepKey === step.clientKey && problem.kind === 'unavailable')
    for (const { field, message } of known ? [] : checked.filter(({ stepId }) => stepId === id))
      add({ kind: 'unavailable', field: field ?? undefined, text: message, blocksSave: true })
  })
  return problems
}

/** Stands for the setting After the run where a problem names a field. */
export const afterRunField = 'after-run'

export const blockingProblems = (problems: readonly WorkflowProblem[]) =>
  problems.filter(({ blocksSave }) => blocksSave)
