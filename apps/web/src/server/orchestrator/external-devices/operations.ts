import { randomUUID } from 'node:crypto'
import { isExternalAdbTcpEndpoint } from '@rebroid/core/android/android-device'
import {
  checkExternalTcpEndpointSchema,
  connectExternalDeviceSchema,
  openExternalViewerSchema,
  pairWirelessExternalDeviceSchema,
  registerTcpExternalDeviceSchema,
  registerUsbExternalDeviceSchema,
  rememberExternalDeviceSchema,
  setExternalDeviceUnattendedConnectSchema,
  verifyExternalDeviceSchema
} from '@rebroid/core/contracts/external-devices'
import 'server-only'
import { z } from 'zod'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { forbiddenError } from '@/server/auth/permission-errors'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getRequestId } from '@/server/observability/request-id'
import { deleteWebMaintenance, enqueueWebMaintenance } from '@/server/persistence/web-maintenance-repository'
import {
  isOrchestratorErrorCode,
  orchestratorErrorMessage,
  orchestratorErrorMessageKey
} from '@/shared/model/failures/orchestrator-error'
import { hasPermission } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { requireFeature } from '../features'
import { OrchestratorRequestError } from '../request'
import { externalDeviceClient } from './client'
import { loadExternalViewer, runExternalViewerTool } from './viewer'
import type { MessageKey } from '@/i18n/message-key'
import type { OperationErrorCode } from '@/shared/actions/action-result'
import type { OrchestratorErrorCode } from '@/shared/contracts/orchestrator-error'

/** An address as typed. The orchestrator takes no spaces around it. */
const tcpEndpoint = z.string().trim().refine(isExternalAdbTcpEndpoint)
const registration = z.discriminatedUnion('transport', [
  registerUsbExternalDeviceSchema,
  registerTcpExternalDeviceSchema.extend({ endpoint: tcpEndpoint })
])
const tcpCheck = checkExternalTcpEndpointSchema.extend({ endpoint: tcpEndpoint })
const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['refresh', 'disconnect', 'forget', 'forget-trust']) }),
  connectExternalDeviceSchema.extend({ action: z.literal('connect'), endpoint: tcpEndpoint.optional() }),
  verifyExternalDeviceSchema.extend({ action: z.literal('verify') }),
  rememberExternalDeviceSchema.extend({ action: z.literal('remember') }),
  verifyExternalDeviceSchema.pick({ attemptId: true }).extend({ action: z.literal('instructions') }),
  setExternalDeviceUnattendedConnectSchema.extend({ action: z.literal('unattended-connect') }),
  openExternalViewerSchema
    .pick({ attachmentId: true })
    .extend({ action: z.enum(['screenshot', 'preview', 'logcat', 'desktopMode']) }),
  openExternalViewerSchema.omit({ grants: true }).extend({ action: z.literal('viewer') })
])
const forbidden = () => forbiddenError('You lack permission for this device action.')
const invalid = (message: string) => new PublicActionError(message, { code: 'validation', status: 400 })

const context = async (response?: 'api') => {
  const user = await getCurrentUserContext(response)
  return {
    canPreview: hasPermission(user.permissions, 'applications:capture-screenshot'),
    actor: {
      userId: user.ownerUserId,
      administrator: user.isPlatformAdmin,
      canEnroll: hasPermission(user.permissions, 'devices:enroll-external'),
      canUse: hasPermission(user.permissions, 'devices:use-external')
    }
  }
}

export const loadExternalDeviceInventory = async (response?: 'api') => {
  const { actor, canPreview } = await context(response)
  if (response === 'api') await requireFeature('feature.external-devices', response)
  const devices = await externalDeviceClient.list(actor)
  if (!actor.administrator && !actor.canEnroll && !actor.canUse && devices.length === 0) throw forbidden()
  const availability = await externalDeviceClient.availability()
  return {
    devices,
    availability,
    canPreview,
    canEnroll: actor.canEnroll,
    canConnect: actor.canUse,
    administrator: actor.administrator,
    userId: actor.userId
  }
}

export const listExternalUsbCandidates = async () => {
  const { actor } = await context('api')
  if (!actor.canEnroll || !actor.administrator) throw forbidden()
  return externalDeviceClient.candidates(actor).catch(translateBrokerFailure)
}

export const pairExternalWirelessDevice = async (readInput: () => Promise<unknown>) => {
  const { actor } = await context('api')
  if (!actor.canEnroll || !actor.canUse) throw forbidden()
  const input = pairWirelessExternalDeviceSchema.safeParse(await readInput())
  if (!input.success) throw invalid('Check the Android pairing details.')
  return externalDeviceClient.pairWireless(input.data, actor).catch((error: unknown) => {
    if (error instanceof OrchestratorRequestError && error.status === 404)
      throw new PublicActionError(
        'The running services do not support wireless pairing. Check that the External ADB broker and orchestrator are running matching builds.',
        {
          code: 'upstream_unavailable',
          status: 503
        }
      )
    return translateBrokerFailure(error)
  })
}

export const checkExternalTcpEndpoint = async (readInput: () => Promise<unknown>) => {
  const { actor } = await context('api')
  if (!actor.canEnroll) throw forbidden()
  const input = tcpCheck.safeParse(await readInput())
  if (!input.success) throw invalid('Enter an approved IPv4 address and TCP port.')
  return externalDeviceClient.checkTcp(input.data.endpoint, actor).catch(translateBrokerFailure)
}

export const registerExternalDevice = async (readInput: () => Promise<unknown>) => {
  const { actor } = await context('api')
  if (!actor.canEnroll) throw forbidden()
  const input = registration.safeParse(await readInput())
  if (!input.success) throw invalid('Check the device name and connection target.')
  if (input.data.transport === 'usb' && !actor.administrator) throw forbidden()
  const device = await externalDeviceClient.register(input.data, actor).catch(translateBrokerFailure)
  recordApplicationAudit(actor.userId, 'application.external.register', device)
  return device
}

type Command = z.infer<typeof command>
type Action = Command['action']
type Actor = Awaited<ReturnType<typeof context>>['actor']
/** The command variant for one action, with `action` narrowed to it. */
type CommandFor<A extends Action> = Command extends infer Variant
  ? Variant extends { action: infer Accepted }
    ? A extends Accepted
      ? Variant & { action: A }
      : never
    : never
  : never
interface Operation<A extends Action> {
  id: string
  actor: Actor
  input: CommandFor<A>
}

const forgetDevice = async ({ id, actor }: Operation<'forget'>) => {
  const device = await externalDeviceClient.get(id, actor).catch(translateBrokerFailure)
  const jobId = randomUUID()
  const tracked = enqueueWebMaintenance(
    {
      id: jobId,
      kind: 'external-device-deletion',
      applicationId: id,
      requestId: await getRequestId()
    },
    Date.now() + 30_000
  )
  try {
    const result = await externalDeviceClient.forget(id, actor)
    recordApplicationAudit(actor.userId, 'application.external.forget', device)
    return result
  } catch (error) {
    if (tracked && error instanceof OrchestratorRequestError && error.status === 403) deleteWebMaintenance(jobId)
    return translateBrokerFailure(error)
  }
}

/** Quotas of the device owner, who must still be allowed to use external devices. */
const connectingOwnerQuotas = async (id: string, actor: Actor) => {
  const registeredDevice = await externalDeviceClient.get(id, actor).catch(translateBrokerFailure)
  const owner = await userService.getUserById(registeredDevice.ownerUserId)
  if (
    !owner ||
    owner.disabled ||
    owner.passwordChangeRequired ||
    !hasPermission(owner.effectivePermissions, 'devices:use-external')
  )
    throw forbidden()
  return owner.effectiveQuotas
}

const connectDevice = async ({ id, actor, input }: Operation<'connect'>) => {
  if (!actor.canUse || (input.endpoint && !actor.canEnroll)) throw forbidden()
  const quotas = await connectingOwnerQuotas(id, actor)
  const device = await externalDeviceClient
    .command(id, 'connect', actor, quotas, input.endpoint)
    .catch(translateBrokerFailure)
  recordApplicationAudit(actor.userId, 'application.external.connect', device)
  return device
}

const viewerTool = ({ id, input }: Operation<'screenshot' | 'preview' | 'logcat' | 'desktopMode'>) =>
  runExternalViewerTool(id, input.attachmentId, input.action).catch(translateBrokerFailure)

const operations: { [A in Action]: (operation: Operation<A>) => Promise<unknown> } = {
  viewer: ({ id, input }) =>
    loadExternalViewer(id, input.attachmentId, input.display, input.desktopMode).catch(translateBrokerFailure),
  screenshot: viewerTool,
  preview: viewerTool,
  logcat: viewerTool,
  desktopMode: viewerTool,
  instructions: ({ id, actor, input }) => {
    if (!actor.canEnroll) throw forbidden()
    return externalDeviceClient.instructions(id, input.attemptId, actor).catch(translateBrokerFailure)
  },
  verify: async ({ id, actor, input: { attemptId, proof, code } }) => {
    if (!actor.canEnroll) throw forbidden()
    const device = await externalDeviceClient.verify(id, attemptId, proof, actor, code).catch(translateBrokerFailure)
    recordApplicationAudit(actor.userId, 'application.external.verify', device, { proof })
    return device
  },
  remember: async ({ id, actor, input: { attachmentId, unattendedConnect = false } }) => {
    if (!actor.canEnroll || (unattendedConnect && !actor.canUse)) throw forbidden()
    const device = await externalDeviceClient
      .remember(id, attachmentId, unattendedConnect, actor)
      .catch(translateBrokerFailure)
    recordApplicationAudit(actor.userId, 'application.external.remember', device, {
      remembered: device.remembered,
      unattendedConnect: device.unattendedConnect
    })
    return device
  },
  'forget-trust': async ({ id, actor }) => {
    if (!actor.administrator && !actor.canEnroll && !actor.canUse) throw forbidden()
    const device = await externalDeviceClient.forgetTrust(id, actor).catch(translateBrokerFailure)
    recordApplicationAudit(actor.userId, 'application.external.forget-trust', device)
    return device
  },
  'unattended-connect': async ({ id, actor, input }) => {
    if (!actor.canEnroll || !actor.canUse) throw forbidden()
    const device = await externalDeviceClient
      .setUnattendedConnect(id, input.enabled, actor)
      .catch(translateBrokerFailure)
    recordApplicationAudit(actor.userId, 'application.external.unattended-connect', device, {
      enabled: device.unattendedConnect
    })
    return device
  },
  forget: forgetDevice,
  connect: connectDevice,
  refresh: ({ id, actor }) => {
    if (!actor.canEnroll && !actor.canUse) throw forbidden()
    return externalDeviceClient.command(id, 'refresh', actor).catch(translateBrokerFailure)
  },
  disconnect: async ({ id, actor }) => {
    const device = await externalDeviceClient.command(id, 'disconnect', actor).catch(translateBrokerFailure)
    recordApplicationAudit(actor.userId, 'application.external.disconnect', device)
    return device
  }
}

export const operateExternalDevice = async (id: string, readInput: () => Promise<unknown>) => {
  const { actor } = await context('api')
  const input = command.safeParse(await readInput())
  if (!input.success || !z.uuid().safeParse(id).success) throw invalid('Invalid device operation.')
  // The table is keyed by action, so each handler receives its own command variant.
  const operate = operations[input.data.action] as (operation: Operation<Action>) => Promise<unknown>
  return operate({ id, actor, input: input.data })
}

type ExternalMessage = { text: string; key: MessageKey }

/** A web-authored broker message, with its translation. */
const externalMessage = (key: string, text: string): ExternalMessage => ({
  text,
  key: `errors.external.${key}` as MessageKey
})
const externalDevicesUnavailable = externalMessage(
  'unavailable',
  'External devices are unavailable. Check System → Features and the broker deployment.'
)

/**
 * How broker failures reach the operator. Without a message, the shared
 * orchestrator error catalog words the failure.
 */
const brokerFailures: Partial<
  Record<OrchestratorErrorCode, { code: OperationErrorCode; status: number; message?: ExternalMessage }>
> = {
  open_app_quota_exceeded: {
    code: 'conflict',
    status: 409,
    message: externalMessage('quotaReached', 'Open device limit reached. Disconnect or stop a device first.')
  },
  feature_disabled: { code: 'conflict', status: 409, message: externalDevicesUnavailable },
  feature_unsupported: { code: 'conflict', status: 409, message: externalDevicesUnavailable },
  external_adb_endpoint_forbidden: {
    code: 'external_endpoint_not_allowed',
    status: 400,
    message: externalMessage('endpointForbidden', 'An administrator must allow this address in External ADB.')
  },
  external_device_trust_disabled: { code: 'forbidden', status: 403 },
  external_adb_already_registered: {
    code: 'conflict',
    status: 409,
    message: externalMessage('alreadyRegistered', 'This device is already registered.')
  },
  external_adb_broker_outdated: { code: 'conflict', status: 409 },
  external_desktop_unavailable: { code: 'conflict', status: 409 }
}

const brokerStatusFailures: Partial<Record<number, { code: OperationErrorCode; message: ExternalMessage }>> = {
  404: { code: 'not_found', message: externalMessage('notFound', 'External device not found.') },
  503: {
    code: 'upstream_unavailable',
    message: {
      text: orchestratorErrorMessage('external_adb_broker_unavailable', '') ?? 'External ADB is unavailable.',
      key: 'errors.orchestrator.external_adb_broker_unavailable'
    }
  },
  409: {
    code: 'conflict',
    message: externalMessage('connectionChanged', 'Check the current device connection and verification details.')
  }
}

function translateBrokerFailure(error: unknown): never {
  if (!(error instanceof OrchestratorRequestError)) throw error
  const code = error.details?.code
  const failure = isOrchestratorErrorCode(code) ? brokerFailures[code] : undefined
  if (failure) {
    if (failure.message) {
      throw new PublicActionError(failure.message.text, {
        code: failure.code,
        status: failure.status,
        messageKey: failure.message.key
      })
    }
    const message = orchestratorErrorMessage(code, error.message)
    const messageKey = orchestratorErrorMessageKey(code)
    if (message) {
      throw new PublicActionError(message, {
        code: failure.code,
        status: failure.status,
        ...(messageKey && { messageKey })
      })
    }
  }
  const statusFailure = brokerStatusFailures[error.status]
  if (statusFailure)
    throw new PublicActionError(statusFailure.message.text, {
      code: statusFailure.code,
      status: error.status,
      messageKey: statusFailure.message.key
    })
  throw error
}
