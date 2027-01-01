import {
  offersAll,
  type TargetCapability,
  type WorkflowTargetOffer
} from '@rebroid/core/automation/target-capabilities'
import { adHocStepLimit } from '@rebroid/core/contracts/automation-runs'
import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { startSteps } from '@/server/orchestrator/automations/step-runs'
import { auditedTarget } from '@/server/orchestrator/automations/target-audit'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { connectedMachine, machineField, usableMachine } from './machines'
import { hasEnded, lookAnswer, runAnswer } from './run-answer'
import { endOfRun, pictureOf } from './runs'
import { notation } from './signature'
import { readSteps, stepSignature } from './steps'
import { defineTool, detailField, recordField, textField, type RunningCall } from './tool'

const capture = { uses: 'screen.capture', with: {} }

const stepField = z.strictObject({
  uses: textField().describe('From list_steps.'),
  with: recordField(z.unknown()).default({}),
  timeoutMs: z.int().min(1_000).max(300_000).optional()
})
type Step = z.output<typeof stepField>

const pictureField = z
  .enum(['auto', 'always', 'never'])
  .default('auto')
  .describe('auto: after steps that touch the screen, and after a failure.')
type PictureChoice = z.output<typeof pictureField>

/** What a step needs when it changes what the screen shows. */
const touching: readonly TargetCapability[] = ['pointer', 'text', 'desktop-input', 'android', 'android-system']

const connect = async (call: RunningCall, wanted: string) => {
  const { actor } = call
  const target = await usableMachine(actor, wanted)
  call.about(auditedTarget(target))
  const machine = await connectedMachine(actor, target)
  const type: WorkflowTargetOffer = 'attachmentId' in machine ? 'external-device' : target.kind
  const offered = new Map((await readSteps(actor, type)).map(step => [step.uses, step]))
  return { machine, type, offered }
}
type Connected = Awaited<ReturnType<typeof connect>>

/** Starts the steps, and says what a step takes when its input was wrong. */
const start = async (call: RunningCall, { machine, offered }: Connected, steps: Step[], endWithPicture: boolean) => {
  try {
    return await startSteps(call.actor, machine, steps, { endWithPicture })
  } catch (error) {
    const wrong = error instanceof OrchestratorRequestError && /^Invalid input for ([\w.]+):/.exec(error.message)
    const step = wrong ? offered.get(wrong[1]) : undefined
    if (!wrong || !step) throw error
    throw new PublicActionError(`${error.message}\n${step.uses} takes ${stepSignature(step)}\n${notation}`, {
      code: 'validation',
      status: 400
    })
  }
}

/** A picture after steps that failed, since a run takes one only when it went well. Nothing else depends on it. */
const pictureAfterFailure = async (call: RunningCall, connected: Connected) => {
  try {
    const { id } = await start(call, connected, [capture], false)
    const run = await endOfRun(id, call, 8_000)
    return run.status === 'success' ? await pictureOf(call, run) : null
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}

const run = async (
  call: RunningCall,
  wanted: string,
  steps: Step[],
  { picture, irreversibly = false }: { picture: PictureChoice; irreversibly?: boolean }
) => {
  const connected = await connect(call, wanted)
  const { offered } = connected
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
  const shows = picture !== 'never' && offered.has(capture.uses)
  const touchesScreen = steps.some(({ uses }) => offered.get(uses)?.needs.some(need => touching.includes(need)))
  const { id } = await start(call, connected, steps, shows && (picture === 'always' || touchesScreen))
  const ended = await endOfRun(id, call)
  // A step can also be there to take the picture.
  const taken = picture !== 'never' && hasEnded(ended) ? await pictureOf(call, ended) : null
  const failed = shows && ended.status === 'failed'
  return runAnswer(ended, taken ?? (failed ? await pictureAfterFailure(call, connected) : null), {
    asked: steps.length
  })
}

export const look = defineTool({
  name: 'look',
  title: 'Look at a machine',
  description:
    'Shows the screen: a picture, or the text on it with the place of each, which is less to read and exact to click. Places go from 0 at the left and top to 1 at the right and bottom: divide pixels by the size of the picture. A Docker container has no screen and answers with its state and log.',
  input: z.strictObject({
    machine: machineField,
    show: z.enum(['picture', 'text', 'both']).default('picture'),
    detail: detailField.describe('full: the picture in its own size, and all elements.')
  }),
  hints: { readOnly: true },
  run: async ({ machine: wanted, show, detail }, call) => {
    const connected = await connect(call, wanted)
    const { type, offered } = connected
    if (!offersAll(type, ['screen'])) {
      const { id } = await startSteps(call.actor, connected.machine, [
        { uses: 'machine.readState', with: {} },
        { uses: 'container.readLogs', with: { lines: detail === 'full' ? 500 : 50 } }
      ])
      return lookAnswer(await endOfRun(id, call), null, detail)
    }
    const words = show === 'picture' ? undefined : ['screen.readText', 'screen.readUi'].find(uses => offered.has(uses))
    if (show === 'text' && !words)
      throw new PublicActionError('Text recognition (OCR) is off, so the text cannot be read. Look at the picture.', {
        code: 'validation'
      })
    const { id } = await startSteps(call.actor, connected.machine, [
      ...(show === 'text' ? [] : [capture]),
      // The picture is what counts: with both, the look goes on without the text when that cannot be read.
      ...(words ? [{ uses: words, with: {}, ...(show === 'both' && { onFailure: 'continue' as const }) }] : [])
    ])
    const ended = await endOfRun(id, call)
    return lookAnswer(ended, show !== 'text' && hasEnded(ended) ? await pictureOf(call, ended, detail) : null, detail)
  }
})

export const act = defineTool({
  name: 'act',
  title: 'Use a machine',
  description:
    'Runs up to 20 steps in order on one machine and stops at the first that fails. Send steps together when you are sure of them, and look in between when you are not: an app that is still loading can miss clicks and letters. Never repeat a step whose outcome is uncertain before you looked.',
  input: z.strictObject({
    machine: machineField,
    steps: z.array(stepField).min(1).max(adHocStepLimit),
    picture: pictureField
  }),
  hints: { readOnly: false },
  audit: ({ steps }) => ({ uses: steps.map(({ uses }) => uses) }),
  run: ({ machine, steps, picture }, call) => run(call, machine, steps, { picture })
})

export const actIrreversibly = defineTool({
  name: 'act_irreversibly',
  title: 'Use a machine, with loss of data',
  description:
    'Runs one step that can lose data for good, such as forcing a machine off, reverting a snapshot, uninstalling an app, deleting a file or running a shell command. Tell the person what will be lost first.',
  input: z.strictObject({ machine: machineField, step: stepField }),
  hints: { readOnly: false, destructive: true },
  audit: ({ step }) => ({ uses: [step.uses] }),
  run: ({ machine, step }, call) => run(call, machine, [step], { picture: 'auto', irreversibly: true })
})
