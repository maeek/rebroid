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
import { managementLines, objectLines, objectNotation, readSavedSteps } from './saved-steps'
import { notation, signatureOf } from './signature'
import { defineTool, namesField, text } from './tool'
import type { ApiTokenActor } from '@/server/auth/api-tokens'
import type { AutomationCommandOutputMetadata } from '@rebroid/core/automation/definition'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'

/** Not a machine: the steps that a saved workflow can have without one. */
const withoutMachine = 'none'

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

const outputLine = ({ key, description, kind }: AutomationCommandOutputMetadata) =>
  [key, kind && ` (${kind})`, description && ` // ${description}`].filter(Boolean).join('')

const describe = (step: Step, losing: string) =>
  [
    `${step.uses}${step.losesData ? ` (${losing})` : ''}: ${step.description}`,
    `with: ${stepSignature(step)}`,
    ...objectLines(step.uses),
    ...(step.outputs.length > 0 ? [`answers: ${step.outputs.map(outputLine).join('\n ')}`] : [])
  ].join('\n')

const firstSentence = (words: string) => /^.+?[.!?](?=\s|$)/.exec(words)?.[0] ?? words

/** A line for each step, those that can lose data last. */
const listed = (steps: readonly Step[], losing: string) => {
  const lines = (loses: boolean) =>
    steps
      .filter(({ losesData = false }) => losesData === loses)
      .map(({ uses, description }) => `${uses}: ${firstSentence(description)}`)
  const last = lines(true)
  return [...lines(false), ...(last.length > 0 ? [losing, ...last] : [])]
}

const named = (steps: readonly Step[], uses: readonly string[], where: string) => {
  const names = steps.map(step => step.uses)
  const unknown = uses.filter(name => !names.includes(name))
  if (unknown.length > 0) {
    const likely = unknown.flatMap(name => closest(names, name, 3))
    throw new PublicActionError(
      `Not available ${where}: ${unknown.join(', ')}.${likely.length > 0 ? ` The closest: ${likely.join(', ')}.` : ''}`,
      { code: 'validation' }
    )
  }
  return steps.filter(step => uses.includes(step.uses))
}

const answerSavedSteps = async (actor: ApiTokenActor, uses: readonly string[] | undefined) => {
  const steps = await readSavedSteps(actor)
  if (!uses)
    return [
      ...listed(
        steps.filter(({ management }) => !management),
        'These can lose data:'
      ),
      ...managementLines(steps)
    ].join('\n')
  const described = named(steps, uses, 'without a machine').map(step => describe(step, 'can lose data'))
  return [notation, objectNotation, ...described].join('\n\n')
}

export const listSteps = defineTool({
  name: 'list_steps',
  title: 'List steps',
  description:
    'The steps that act can run on a type of machine. The type none has those that only save_workflow takes, which need no machine. Name steps in `uses` for what they take in `with` and what they answer.',
  input: z.strictObject({
    type: z.enum([...machineTypes, withoutMachine]).describe('From list_machines, or none.'),
    uses: namesField.optional()
  }),
  hints: { readOnly: true },
  audit: ({ type }) => ({ type }),
  run: async ({ type, uses }, { actor }) => {
    if (type === withoutMachine) return text(await answerSavedSteps(actor, uses))
    const steps = await readSteps(actor, type)
    if (!uses) return text(listed(steps, 'Only with act_irreversibly:').join('\n'))
    const described = named(steps, uses, 'on this type of machine').map(step => describe(step, 'act_irreversibly'))
    return text([notation, ...described].join('\n\n'))
  }
})
