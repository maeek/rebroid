import 'server-only'
import { actionByName, namedActions, type JsonSchema, type NamedAction } from '../named-actions'
import { workflowFactsOf } from './facts'
import { stepFieldsOf, type StepField } from './step-fields'
import { createdKindOf, stepFactsOf, stepOutputsOf } from './step-outputs'
import type { ManagedKind, ManagementAction } from '@rebroid/core/automation/management/action'

/** An action of the public API as a step of a workflow, with what it takes to run it. */
export type ManagementStep = {
  action: NamedAction
  facts: ManagementAction
  fields: readonly StepField[]
  /** What `with` takes, for the editor and for an assistant that writes a workflow. */
  schema: JsonSchema
  createdKind: ManagedKind | undefined
  /** A person cannot try it from the editor. */
  onlyInRun: boolean
  /** What nobody said about the action, which the spec refuses. */
  problems: readonly string[]
}

const answersEarly = ({ op }: NamedAction) => op.status === 201 || op.status === 202

const missingFacts = (action: NamedAction, createdKind: ManagedKind | undefined) => {
  const { done, creates } = stepFactsOf(action)
  const problems: string[] = []
  if (answersEarly(action) && !done) problems.push('`done` has to say how its work ends.')
  if (action.op.status === 201 && creates === undefined)
    problems.push('`creates` has to say what it creates and what removes that again.')
  if (creates && !createdKind) problems.push('`creates` needs the kind of what it creates.')
  if (typeof done === 'object' && !actionByName.has(done.read)) problems.push(`There is no action ${done.read}.`)
  return problems
}

const describe = (plain: NamedAction): ManagementStep | undefined => {
  const workflow = workflowFactsOf(plain)
  if (workflow && 'not' in workflow) return undefined
  const action = { ...plain, workflow }
  const { done, creates, heldMachine, twin, rare, onlyInRun = false } = workflow ?? {}
  const createdKind = createdKindOf(action, actionByName)
  const { fields, schema, problems } = stepFieldsOf(action)
  const reader = typeof done === 'object' && !done.withoutOutputs ? actionByName.get(done.read) : undefined
  const own = stepOutputsOf(action, createdKind)
  const known = new Set(own.map(({ key }) => key))
  const followed = reader ? stepOutputsOf(reader, undefined).filter(({ key }) => !known.has(key)) : []
  return {
    action,
    fields,
    schema,
    createdKind,
    onlyInRun,
    problems: [...problems, ...missingFacts(action, createdKind)],
    facts: {
      uses: `rebroid.${action.name}`,
      rule: action.rule,
      ...(action.op.method === 'GET' && { reads: true }),
      ...(action.losesData && { losesData: true }),
      fields: Object.fromEntries(fields.map(({ name, facts }) => [name, facts])),
      outputs: [...own, ...followed],
      ...(creates && { creates: { output: creates.output, undo: creates.undo } }),
      ...(heldMachine && { heldMachine }),
      ...(twin && { twin }),
      ...(rare && { rare })
    }
  }
}

/** Every action that is a step, by the name of the step. */
export const managementSteps: ReadonlyMap<string, ManagementStep> = new Map(
  namedActions.flatMap(action => {
    const step = describe(action)
    return step ? [[step.facts.uses, step] as const] : []
  })
)
