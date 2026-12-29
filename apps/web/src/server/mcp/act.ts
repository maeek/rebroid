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
import { connectedMachine, machineField } from './machines'
import { answerWhenEnded } from './runs'
import { readSteps } from './steps'
import { defineTool, type ToolCall } from './tool'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

const picture = { uses: 'screen.capture', with: {} }

/** After a step that uses one of these there may be no screen, and a failed picture would look like a failed step. */
const darkening: readonly TargetCapability[] = ['stop', 'pause', 'restart', 'reset', 'snapshots']

const stepField = z.strictObject({
  uses: z.string().min(1).max(120).describe('The name of the step from list_steps.'),
  with: z.record(z.string(), z.unknown()).default({}).describe('What the step takes. list_steps describes it.'),
  timeoutMs: z.int().min(1_000).max(300_000).optional().describe('How long the step may take.')
})
type Step = z.output<typeof stepField>

/** The target as an audit entry names it. */
const named = (target: WorkflowTargetRef) => ({
  targetKind: target.kind,
  ...(target.kind === 'virtual-machine' && { targetHostId: target.hostId, targetDeviceId: target.uuid }),
  ...(target.kind === 'container' && { targetDeviceId: target.name }),
  ...((target.kind === 'device' || target.kind === 'container-workspace') && { targetDeviceId: target.id })
})

const connect = async ({ actor }: ToolCall, target: WorkflowTargetRef) => {
  const machine = await connectedMachine(actor, target)
  const type: WorkflowTargetOffer = 'attachmentId' in machine ? 'external-device' : target.kind
  return { machine, type }
}

/** Runs the steps and ends with a picture, on a machine that has a screen. */
const run = async (
  call: ToolCall,
  target: WorkflowTargetRef,
  steps: Step[],
  { irreversibly = false }: { irreversibly?: boolean } = {}
) => {
  const { machine, type } = await connect(call, target)
  const offered = new Map((await readSteps(call.actor, type)).map(step => [step.uses, step]))
  if (!irreversibly) {
    const losing = steps.filter(({ uses }) => offered.get(uses)?.losesData)
    if (losing.length > 0)
      throw new PublicActionError(
        `These steps can lose data for good: ${losing.map(({ uses }) => uses).join(', ')}. Run each with act_irreversibly.`,
        { code: 'validation' }
      )
  }
  const last = offered.get(steps.at(-1)!.uses)
  const needsPicture =
    offersAll(type, ['screen']) && last?.uses !== picture.uses && !last?.needs.some(need => darkening.includes(need))
  const { id } = await startSteps(call.actor, machine, needsPicture ? [...steps, picture] : steps)
  return answerWhenEnded(id, call)
}

export const look = defineTool({
  name: 'look',
  title: 'Look at a machine',
  description:
    'Takes a picture of the screen and reads the text on it. Positions go from 0 at the left and top to 1 at the right and bottom. A Docker container has no screen: it answers with its state and its newest log lines.',
  input: z.strictObject({ target: machineField }),
  hints: { readOnly: true },
  audit: ({ target }) => named(target),
  run: async ({ target }, call) => {
    const { machine, type } = await connect(call, target)
    // The picture comes first, so that it is there also when no text can be read.
    const steps = offersAll(type, ['screen'])
      ? [picture, { uses: 'screen.readText', with: {} }]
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
    'Runs up to 20 steps in order on one machine and stops at the first that fails. Returns the result of each step and a picture of the end. Send steps together when you are sure of them, and look in between when you are not. Never repeat a step whose outcome is uncertain before you looked.',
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
    'Runs one step that can lose data for good, such as forcing a machine off, reverting a snapshot, uninstalling an app, deleting a file or running a shell command. Tell the person what will be lost first.',
  input: z.strictObject({ target: machineField, step: stepField }),
  hints: { readOnly: false, destructive: true },
  audit: ({ target, step }) => ({ ...named(target), uses: [step.uses] }),
  run: ({ target, step }, call) => run(call, target, [step], { irreversibly: true })
})
