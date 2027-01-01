import { offersAll, type WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'
import { adHocStepLimit } from '@rebroid/core/contracts/automation-runs'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { startSteps } from '@/server/orchestrator/automations/step-runs'
import { auditedTarget } from '@/server/orchestrator/automations/target-audit'
import { connectedMachine, machineField } from './machines'
import { answerWhenEnded } from './runs'
import { readSteps } from './steps'
import { defineTool, type ToolCall } from './tool'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

const picture = { uses: 'screen.capture', with: {} }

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

/** Runs the steps. They end with a picture where the token may take one and the machine has something to show. */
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
  const { id } = await startSteps(call.actor, machine, steps, { endWithPicture: offered.has(picture.uses) })
  return answerWhenEnded(id, call)
}

export const look = defineTool({
  name: 'look',
  title: 'Look at a machine',
  description:
    'Takes a screenshot and returns it as a picture. Where text recognition (OCR) is on, and on Android without it, it also returns the text on the screen with its positions. Positions go from 0 at the left and top to 1 at the right and bottom. A Docker container has no screen: it answers with its state and its newest log lines.',
  input: z.strictObject({ target: machineField }),
  hints: { readOnly: true },
  audit: ({ target }) => auditedTarget(target),
  run: async ({ target }, call) => {
    const { machine, type, offered } = await connect(call, target)
    // The picture is what counts: the look goes on without the text when that cannot be read.
    const words = ['screen.readText', 'screen.readUi'].find(uses => offered.has(uses))
    const steps = offersAll(type, ['screen'])
      ? [picture, ...(words ? [{ uses: words, with: {}, onFailure: 'continue' as const }] : [])]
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
    steps: z.array(stepField).min(1).max(adHocStepLimit)
  }),
  hints: { readOnly: false },
  audit: ({ target, steps }) => ({ ...auditedTarget(target), uses: steps.map(({ uses }) => uses) }),
  run: ({ target, steps }, call) => run(call, target, steps)
})

export const actIrreversibly = defineTool({
  name: 'act_irreversibly',
  title: 'Use a machine, with loss of data',
  description:
    'Runs one step that can lose data for good, such as forcing a machine off, stopping a container, reverting a snapshot, uninstalling an app, deleting a file or running a shell command. Tell the person what will be lost first.',
  input: z.strictObject({ target: machineField, step: stepField }),
  hints: { readOnly: false, destructive: true },
  audit: ({ target, step }) => ({ ...auditedTarget(target), uses: [step.uses] }),
  run: ({ target, step }, call) => run(call, target, [step], { irreversibly: true })
})
