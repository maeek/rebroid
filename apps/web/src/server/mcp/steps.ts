import { stepOn } from '@rebroid/core/automation/step-on'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assertAutomationPermission, listCommandsFor } from '@/server/orchestrator/automations/action-helpers'
import { assertAssistantTarget, assistantMayUseStep } from '@/server/orchestrator/automations/assistant-rules'
import { mayUseShellStep } from '@/server/orchestrator/automations/shell-rules'
import { assertMayUseKind, kindOf } from '@/server/orchestrator/automations/target-permissions'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { defineTool, json } from './tool'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

const machineTypes = [
  'device',
  'external-device',
  'virtual-machine',
  'container-workspace',
  'container'
] as const satisfies readonly WorkflowTargetOffer[]

/** The steps that the token may use on a type of machine, and that work while the features are as they are. */
export const readSteps = async (actor: ApiTokenActor, type: WorkflowTargetOffer) => {
  assertAutomationPermission(actor, 'automations:run')
  assertMayUseKind(actor, kindOf(type))
  assertAssistantTarget(actor.scopes, type)
  const [steps, features] = await Promise.all([listCommandsFor(actor, type), loadFeatureFlags()])
  return (
    steps
      .filter(({ uses }) => assistantMayUseStep(actor.scopes, uses, type) && mayUseShellStep(actor.scopes, uses))
      .filter(({ feature }) => !feature || isFeatureEffective(features, feature))
      // These also work without a model, but what they add for an assistant is the model: it sees and reads by itself.
      .filter(({ needs }) => !needs.includes('ai') || isFeatureEffective(features, 'feature.ai'))
      .map(step => ({ ...step, ...stepOn(step, kindOf(type)) }))
  )
}

export const listSteps = defineTool({
  name: 'list_steps',
  title: 'List steps',
  description:
    'Lists the steps that act can run on a type of machine. Name steps in `uses` to get what they take in `with` and what they answer. A step with `losesData` runs only with act_irreversibly.',
  input: z.strictObject({
    type: z.enum(machineTypes).describe('The `type` of the machine from list_machines.'),
    uses: z.array(z.string().max(120)).min(1).max(20).optional().describe('Steps to describe in full.')
  }),
  hints: { readOnly: true },
  audit: ({ type }) => ({ type }),
  run: async ({ type, uses }, { actor }) => {
    const steps = await readSteps(actor, type)
    if (!uses)
      return json(steps.map(({ uses: name, description, losesData }) => ({ uses: name, description, losesData })))
    const unknown = uses.filter(name => !steps.some(step => step.uses === name))
    if (unknown.length > 0)
      throw new PublicActionError(`Not available on this type of machine: ${unknown.join(', ')}.`, {
        code: 'validation'
      })
    return json(
      steps
        .filter(step => uses.includes(step.uses))
        .map(({ uses: name, description, losesData, inputSchema, outputs }) => ({
          uses: name,
          description,
          losesData,
          with: inputSchema,
          answers: outputs.map(({ key, description: meaning }) => ({ key, meaning }))
        }))
    )
  }
})
