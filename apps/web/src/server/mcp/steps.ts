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
import { closest } from './closest'
import { notation, signatureOf } from './signature'
import { defineTool, namesField, text } from './tool'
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
  assertAssistantTarget(actor, type)
  const [steps, features] = await Promise.all([listCommandsFor(actor, type), loadFeatureFlags()])
  return (
    steps
      .filter(({ uses }) => assistantMayUseStep(actor, uses, type) && mayUseShellStep(actor, uses))
      .filter(({ feature }) => !feature || isFeatureEffective(features, feature))
      // These also work without a model, but what they add for an assistant is the model: it sees and reads by itself.
      .filter(({ needs }) => !needs.includes('ai') || isFeatureEffective(features, 'feature.ai'))
      .map(step => ({ ...step, ...stepOn(step, kindOf(type)) }))
  )
}
type Step = Awaited<ReturnType<typeof readSteps>>[number]

/** What a step takes in `with`. */
export const stepSignature = ({ inputSchema }: Pick<Step, 'inputSchema'>) => signatureOf(inputSchema)

const describe = (step: Step) =>
  [
    `${step.uses}${step.losesData ? ' (act_irreversibly)' : ''}: ${step.description}`,
    `with: ${stepSignature(step)}`,
    ...(step.outputs.length > 0
      ? [`answers: ${step.outputs.map(({ key, description }) => `${key} // ${description}`).join('\n ')}`]
      : [])
  ].join('\n')

const firstSentence = (words: string) => /^.+?[.!?](?=\s|$)/.exec(words)?.[0] ?? words

export const listSteps = defineTool({
  name: 'list_steps',
  title: 'List steps',
  description:
    'The steps that act can run on a type of machine. Name steps in `uses` for what they take in `with` and what they answer.',
  input: z.strictObject({
    type: z.enum(machineTypes).describe('From list_machines.'),
    uses: namesField.optional()
  }),
  hints: { readOnly: true },
  audit: ({ type }) => ({ type }),
  run: async ({ type, uses }, { actor }) => {
    const steps = await readSteps(actor, type)
    if (!uses) {
      const lines = (losing: boolean) =>
        steps
          .filter(({ losesData = false }) => losesData === losing)
          .map(({ uses: name, description }) => `${name}: ${firstSentence(description)}`)
      const losing = lines(true)
      return text(
        [...lines(false), ...(losing.length > 0 ? ['Only with act_irreversibly:', ...losing] : [])].join('\n')
      )
    }
    const names = steps.map(step => step.uses)
    const unknown = uses.filter(name => !names.includes(name))
    if (unknown.length > 0) {
      const likely = unknown.flatMap(name => closest(names, name, 3))
      throw new PublicActionError(
        `Not available on this type of machine: ${unknown.join(', ')}.${likely.length > 0 ? ` The closest: ${likely.join(', ')}.` : ''}`,
        { code: 'validation' }
      )
    }
    return text([notation, ...steps.filter(step => uses.includes(step.uses)).map(describe)].join('\n\n'))
  }
})
