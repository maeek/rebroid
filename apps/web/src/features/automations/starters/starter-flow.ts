import { workflowStarter, type StarterId } from './workflow-starters'
import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

export type FlowNode =
  | { kind: 'step'; id: string; uses: string }
  | { kind: 'machines'; id: string; machineType: WorkflowMachineType; nodes: FlowNode[] }
  | { kind: 'forEach'; id: string; nodes: FlowNode[] }

const verbOf = (uses: string) => uses.slice(uses.lastIndexOf('.') + 1)

export const deletes = (uses: string) => /^(delete|remove)/.test(verbOf(uses))

/** What a person would say the steps do. A step that only reads a list for the next one is left out. */
const nodesOf = (steps: readonly AutomationDefinitionStep[]): FlowNode[] =>
  steps.flatMap((step): FlowNode[] => {
    if ('uses' in step)
      return verbOf(step.uses).startsWith('list') ? [] : [{ kind: 'step', id: step.id, uses: step.uses }]
    if (step.type === 'machines')
      return [{ kind: 'machines', id: step.id, machineType: step.machineType, nodes: nodesOf(step.steps) }]
    if (step.type === 'repeat') return [{ kind: 'forEach', id: step.id, nodes: nodesOf(step.steps) }]
    return step.type === 'always' ? nodesOf(step.steps) : []
  })

const noText = { title: () => '', step: () => '' }

/** The steps of a common job, read from the workflow that it puts into the editor. */
export const starterFlow = (id: StarterId) => {
  const { definition, asksWhen } = workflowStarter(id, noText)
  return { scheduled: asksWhen, nodes: nodesOf(definition.spec.steps) }
}
