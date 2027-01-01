import 'server-only'
import { forbiddenError } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { canTargetExternalDevice } from '@/shared/permissions/external-devices'
import { ownedRuntimeControlMessage } from '../applications/actions/common/action-helpers'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { externalDeviceClient } from '../external-devices/client'
import { isFeatureOffError, OrchestratorRequestError } from '../request'
import {
  assertAutomationPermission,
  assertMayViewTarget,
  assertRunProfilePermission,
  type ProfileChoice,
  type requireAutomationUser
} from './action-helpers'
import { assertAssistantMay } from './assistant-rules'
import { orchestratorAutomationsClient } from './client'
import { assertDefinitionPermissions } from './definition-permissions'
import { assertMayUseKind, targetKindOf } from './target-permissions'
import type { PlannedTrigger } from '@/server/public-api/steps/step-access'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'
import type { WorkflowTargetOffer } from '@rebroid/core/automation/target-capabilities'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

type Account = Awaited<ReturnType<typeof requireAutomationUser>>

/** What a start may choose for a device. No other machine takes any of it. */
interface DeviceChoice extends ProfileChoice {
  /** The verified connection of a connected device. */
  attachmentId?: string
  startPolicy?: string
}

/**
 * Who asks, which decides how the connection of a connected device is named.
 * - `person` names the verified connection that they see.
 * - `editor` takes the verified connection that the device has now, unless one is named.
 * - `token` may leave it out when the owner lets workflows connect the device.
 * - `assistant` never names it and takes the one that the device has now. Without one, the orchestrator still answers a
 *   repeated request with its first run, and refuses a new one unless the owner lets workflows connect the device.
 * - `plan` runs later, such as a schedule or a webhook, so the device may be offline now.
 */
type Asker = 'person' | 'editor' | 'token' | 'assistant' | 'plan'

interface StartRequest {
  workflowId: string
  /** Null for a workflow that runs without a machine. */
  target: WorkflowTargetRef | null
  device?: DeviceChoice
  by: Asker
  /** What a plan starts on. Its limits for management steps then count as well. */
  trigger?: PlannedTrigger
  /** The inputs that the deliveries of a webhook fill in. */
  delivered?: readonly string[]
  /** Runs these steps in place of the saved ones. */
  draft?: AutomationDefinition
  /** The plan already has this workflow and this machine. It stays editable when it can no longer run. */
  stored?: boolean
}

/** A connected device of the account, or undefined for a managed one. Throws for any other. */
const findConnectedDevice = async (user: Account, id: string) => {
  if (!id) throw new PublicActionError('Choose a target device.', { code: 'validation', status: 400 })
  try {
    const { ownerUserId } = await orchestratorAppCatalogClient.getViewerRuntime(id)
    if (ownerUserId !== user.ownerUserId) throw forbiddenError(ownedRuntimeControlMessage)
    return undefined
  } catch (error) {
    if (!(error instanceof OrchestratorRequestError) || error.status !== 404) throw error
    assertAutomationPermission(user, 'devices:use-external')
    const device = await externalDeviceClient.get(id, {
      userId: user.ownerUserId,
      administrator: user.isPlatformAdmin
    })
    if (!canTargetExternalDevice(user, device)) {
      throw new PublicActionError('Target device was not found.', { code: 'not_found', status: 404 })
    }
    return device
  }
}

type ConnectedDevice = Awaited<ReturnType<typeof findConnectedDevice>>

/** The device was removed, its feature is off, or the account may no longer use it. */
const isLostDevice = (error: unknown) =>
  isFeatureOffError(error) ||
  ((error instanceof OrchestratorRequestError || error instanceof PublicActionError) &&
    (error.status === 403 || error.status === 404))

const readyAttachment = (device: NonNullable<ConnectedDevice>) =>
  device.connection.state === 'ready' ? device.connection.attachmentId : null

const assertCurrentAttachment = (device: ConnectedDevice, attachmentId: string | undefined) => {
  const isCurrent = device
    ? attachmentId !== undefined && attachmentId === readyAttachment(device)
    : attachmentId === undefined
  if (isCurrent) return
  throw new PublicActionError('The verified attachment changed. Open the device viewer again.', {
    code: 'conflict',
    status: 409
  })
}

/** The connection that a run is bound to. Undefined when it has none, or makes its own. */
const connectionFor = (device: ConnectedDevice, requested: string | undefined, by: Asker) => {
  if (by === 'plan') return undefined
  if (by === 'assistant') return (device && readyAttachment(device)) ?? undefined
  if (by === 'token' && requested === undefined && device?.unattendedConnect) return undefined
  if (by === 'editor' && requested === undefined && device) {
    const current = readyAttachment(device)
    if (current) return current
    throw new PublicActionError('Connect and verify this device before you run the workflow.', {
      code: 'conflict',
      fieldErrors: { attachmentId: ['A verified connection is required.'] },
      status: 409
    })
  }
  assertCurrentAttachment(device, requested)
  return requested
}

const admitDevice = async (
  user: Account,
  id: string,
  choice: DeviceChoice,
  { by, stored }: Pick<StartRequest, 'by' | 'stored'>
) => {
  const startsDevice = choice.startPolicy === 'start-if-needed'
  if (startsDevice) {
    assertAutomationPermission(user, 'applications:start')
    assertAssistantMay(user, 'android.power')
  }
  assertRunProfilePermission(user, choice)
  const connected = await findConnectedDevice(user, id).catch((error: unknown) => {
    if (stored && isLostDevice(error)) return undefined
    throw error
  })
  const attachmentId = connectionFor(connected, choice.attachmentId, by)
  if (connected && (startsDevice || choice.profileMode || choice.profileName)) {
    throw new PublicActionError('External devices use their verified connection without startup or profiles.', {
      code: 'validation'
    })
  }
  return { offer: connected ? ('external-device' as const) : ('device' as const), connected, attachmentId }
}

const admitMachine = async (
  user: Account,
  { target, device = {}, by, stored }: Pick<StartRequest, 'target' | 'device' | 'by' | 'stored'>
): Promise<{ offer: WorkflowTargetOffer | null; connected?: ConnectedDevice; attachmentId?: string }> => {
  if (!target) return { offer: null }
  if (target.kind === 'device') return admitDevice(user, target.id, device, { by, stored })
  assertMayUseKind(user, target.kind)
  // The orchestrator decides whether the machine is there for the account and whether its feature is on.
  if (!stored) assertMayViewTarget(user, target.kind)
  return { offer: target.kind }
}

/**
 * Decides whether an account may start a saved workflow on a machine: the machine, what it chooses for a device, and
 * every step. Every entry asks here, so none of them checks by hand. The orchestrator asks again when the run starts
 * and before each step, and that answer is the final one.
 *
 * Answers with the workflow and with the connection to bind the run to.
 */
export const admitStart = async (user: Account, request: StartRequest) => {
  assertAssistantMay(user, 'workflow.run')
  const machine = await admitMachine(user, request)
  const workflow = await orchestratorAutomationsClient.get(user.ownerUserId, request.workflowId)
  // A plan cannot run once its workflow is for another type, but it can still be renamed or turned off.
  if (!request.stored || targetKindOf(workflow.definition) === (request.target?.kind ?? null))
    await assertDefinitionPermissions(user, request.draft ?? workflow.definition, machine.offer, {
      trigger: request.trigger,
      delivered: request.delivered,
      ofPerson: !workflow.changedByAssistant
    })
  return { workflow, ...machine }
}

/** Decides the same for steps without a saved workflow. They never start a device or pick its profile. */
export const admitSteps = async (
  user: Account,
  { target, attachmentId }: { target: WorkflowTargetRef | null; attachmentId?: string },
  definition: AutomationDefinition
) => {
  const { offer } = await admitMachine(user, { target, device: { attachmentId }, by: 'person' })
  await assertDefinitionPermissions(user, definition, offer)
}

/** Decides whether the device agent of an account may use a device, on the connection that the person sees. */
export const admitDeviceAgent = async (user: Account, targetDeviceId: string, attachmentId: string | undefined) =>
  (await admitDevice(user, targetDeviceId, { attachmentId }, { by: 'person' })).offer
