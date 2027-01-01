import { managementAction } from '@rebroid/core/automation/management/find-action'
import 'server-only'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import { assistantMayUseStep } from '@/server/orchestrator/automations/assistant-rules'
import { listWorkflowCommands } from '@/server/orchestrator/automations/workflow-steps'
import { hasScopesBesides } from '@/server/public-api/assistant-rule'
import { managementSteps } from '@/server/public-api/steps/management-steps'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

/** What a saved workflow can do without a machine: wait and decide, run other workflows, and manage Rebroid. */
export const readSavedSteps = async (actor: ApiTokenActor): Promise<WorkflowCommand[]> => {
  assertAutomationPermission(actor, 'automations:manage')
  const hasScope = (uses: string) => {
    const op = managementSteps.get(uses)?.action.op
    return !op || (actor.scopes.includes(op.scope) && hasScopesBesides(actor.scopes, op))
  }
  return (await listWorkflowCommands(actor)).filter(
    ({ uses, needs, unavailable }) =>
      needs.length === 0 && !unavailable && hasScope(uses) && assistantMayUseStep(actor, uses, null)
  )
}

const parted = (uses: string) => {
  const at = uses.lastIndexOf('.')
  return [uses.slice(0, at), uses.slice(at + 1)] as const
}

/** The steps that manage something, a line for each area. There are too many to say of each what it does. */
export const managementLines = (steps: readonly WorkflowCommand[]) => {
  const areas = Map.groupBy(
    steps.filter(({ management }) => management),
    ({ uses }) => parted(uses)[0]
  )
  if (areas.size === 0) return []
  return [
    'These manage Rebroid, * can lose data:',
    ...[...areas].map(
      ([area, own]) =>
        `${area}: ${own.map(({ uses, losesData }) => parted(uses)[1] + (losesData ? '*' : '')).join(', ')}`
    )
  ]
}

/** How a workflow names an object and takes values from other steps, which the types do not say. */
export const objectNotation =
  'A field that names an object takes {id}, with hostId for what is on a host. A machine is {kind: device, id}, {kind: virtual-machine, hostId, uuid}, {kind: container-workspace, id} or {kind: container, name}. Instead, {$ref: {source: stepOutput, stepId, outputKey}} takes what an earlier step answered. A secret is {$input: key} of a secret input of the workflow, and never written.'

/** What the fields of a step name. */
export const objectLines = (uses: string) => {
  const fields = Object.entries(managementAction(uses)?.fields ?? {})
  const named = fields.flatMap(([name, field]) =>
    field.type === 'resource' ? [`${name} is ${field.many ? 'a list of ' : ''}${field.kind}`] : []
  )
  return named.length > 0 ? [`objects: ${named.join(', ')}`] : []
}
