import {
  offersAll,
  type TargetCapability,
  type WorkflowTargetOffer
} from '@rebroid/core/automation/target-capabilities'
import { adHocStepLimit } from '@rebroid/core/contracts/automation-runs'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { startSteps } from '@/server/orchestrator/automations/step-runs'
import { connectedMachine, machineField, named } from './machines'
import { answerWhenEnded } from './runs'
import { readSteps } from './steps'
import { defineTool, type ToolCall } from './tool'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

const picture = { uses: 'screen.capture', with: {} }

/** The picture that shows the end. The steps worked also when there is no screen left to show. */
const lastPicture = { ...picture, onFailure: 'continue' as const }

/** After a step that uses one of these a picture is not worth a try. */
const darkening: readonly TargetCapability[] = ['stop', 'pause', 'restart', 'reset', 'snapshots']

const stepField = z.strictObject({
  uses: z.string().min(1).max(120).describe('The name of the step from list_steps.'),
  with: z.record(z.string(), z.unknown()).default({}).describe('What the step takes. list_steps describes it.'),
  timeoutMs: z.int().min(1_000).max(300_000).optional().describe('How long the step may take.')
})
type Step = z.output<typeof stepField>

const connect = async ({ actor }: ToolCall, target: WorkflowTargetRef) => {
  const machine = await connectedMachine(actor, target)
  const type: WorkflowTargetOffer = 'attachmentId' in machine ? 'external-device' : target.kind
  const offered = new Map((await readSteps(actor, type)).map(step => [step.uses, step]))
  return { machine, type, offered }
}

/** Runs the steps and ends with a picture, where the token may take one. */
const run = async (
  call: ToolCall,
  target: WorkflowTargetRef,
  steps: Step[],
  { irreversibly = false }: { irreversibly?: boolean } = {}
) => {
  const { machine, offered } = await connect(call, target)
  if (!irreversibly) {
    const losing = [...new Set(steps.map(({ uses }) => uses))].flatMap(uses => {
      const step = offered.get(uses)
      return step?.losesData ? `- ${uses}: ${step.description}` : []
    })
    if (losing.length > 0)
      throw new PublicActionError(
        ['These steps can lose data for good. Run each with act_irreversibly.', ...losing].join('\n'),
        { code: 'validation' }
      )
  }
  const last = offered.get(steps.at(-1)!.uses)
  const needsPicture =
    offered.has(picture.uses) && last?.uses !== picture.uses && !last?.needs.some(need => darkening.includes(need))
  const { id } = await startSteps(call.actor, machine, needsPicture ? [...steps, lastPicture] : steps)
  return answerWhenEnded(id, call)
}

export const look = defineTool({
  name: 'look',
  title: 'Look at a machine',
  description:
    'Takes a picture of the screen, and reads the text on it where text recognition is on. Positions go from 0 at the left and top to 1 at the right and bottom. A Docker container has no screen: it answers with its state and its newest log lines.',
  input: z.strictObject({ target: machineField }),
  hints: { readOnly: true },
  audit: ({ target }) => named(target),
  run: async ({ target }, call) => {
    const { machine, type, offered } = await connect(call, target)
    // The picture comes first, so that it is there also when no text can be read.
    const steps = offersAll(type, ['screen'])
      ? [picture, { uses: 'screen.readText', with: {} }].filter(
          ({ uses }) => uses === picture.uses || offered.has(uses)
        )
      : [
          { uses: 'machine.readState', with: {} },
          { uses: 'container.readLogs', with: { lines: 50 } }
        ]
    const { id } = await startSteps(call.actor, machine, steps)
    return answerWhenEnded(id, call)
  }
})

export const act = defineTool({
  name: 'act',
  title: 'Use a machine',
  description:
    'Runs up to 20 steps in order on one machine and stops at the first that fails. Returns the result of each step and a picture of the end. Send steps together when you are sure of them, and look in between when you are not. An app that is still starting or loading can miss clicks and letters: look or wait first. Never repeat a step whose outcome is uncertain before you looked.',
  input: z.strictObject({
    target: machineField,
    steps: z
      .array(stepField)
      .min(1)
      .max(adHocStepLimit - 1)
  }),
  hints: { readOnly: false },
  audit: ({ target, steps }) => ({ ...named(target), uses: steps.map(({ uses }) => uses) }),
  run: ({ target, steps }, call) => run(call, target, steps)
})

export const actIrreversibly = defineTool({
  name: 'act_irreversibly',
  title: 'Use a machine, with loss of data',
  description:
    'Runs one step that can lose data for good, such as forcing a machine off, stopping a container, reverting a snapshot, uninstalling an app, deleting a file or running a shell command. Tell the person what will be lost first.',
  input: z.strictObject({ target: machineField, step: stepField }),
  hints: { readOnly: false, destructive: true },
  audit: ({ target, step }) => ({ ...named(target), uses: [step.uses] }),
  run: ({ target, step }, call) => run(call, target, [step], { irreversibly: true })
})
