import {
  remoteDesktopAttemptsSchema,
  remoteDesktopCheckSchema,
  remoteDesktopIdentitySchema,
  remoteDesktopSessionSchema,
  trustRemoteDesktopSchema
} from '@rebroid/core/contracts/remote-desktops'
import {
  createMachineConnectionSessionSchema,
  machineConnectionSchema,
  machineConnectionsSchema,
  saveMachineConnectionSchema,
  type SaveMachineConnection
} from '@rebroid/core/virtual-machines/connections'
import 'server-only'
import { z } from 'zod'
import { getCurrentUser } from '@/server/auth/authorization'
import { forbiddenError } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput } from '@/server/http/route-input'
import { requireFeature } from '@/server/orchestrator/features'
import { machineConnectionAbilities } from '@/shared/permissions/machine-connections'
import { downloadMachineFile, listMachineFiles, uploadMachineFile } from '../machine-files'
import { encodePathSegment } from '../path-segment'
import { assertSameTarget, remoteDesktopTargetSchema } from '../remote-desktops/target'
import { emptyRequest, jsonRequest, requestVoid } from '../request'
import { authorizeVirtualMachines, scoped, type VirtualMachineCaller } from './caller'
import { mintForBrowser } from './console-sessions'
import { machinePath } from './paths'
import { assertFullConsoleAccess, auditMachineChange, machineRef, type MachineRef } from './rdp'
import type { RemoteDesktopTicket } from '@/shared/contracts/remote-desktops'

const connectionsPath = ({ hostId, uuid }: MachineRef) => `${machinePath(hostId, uuid)}/connections`
const connectionPath = (ref: MachineRef, id: string) => `${connectionsPath(ref)}/${encodePathSegment(id)}`

const parseConnectionId = (value: string) => parseRouteInput(z.uuid(), value, 'Invalid connection.')

/** Seeing and opening a connection takes what RDP of the machine takes. */
const authorizeConnections = async () => {
  const { caller, abilities } = await authorizeVirtualMachines('openConsole')
  await requireFeature('feature.remote-desktops', 'api')
  assertFullConsoleAccess(abilities.console)
  return { caller, abilities }
}

/** For the machine's owner and administrators: the orchestrator finds no machine outside the caller's scope. */
const authorizeConnectionChange = async () => {
  const { caller } = await authorizeConnections()
  const user = await getCurrentUser('api')
  const { manage, typeAddress } = machineConnectionAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!manage) throw forbiddenError('You do not have permission to do that.', 'errors.forbidden')
  return { caller, typeAddress, user }
}

const assertMayTypeAddress = (typeAddress: boolean) => {
  if (!typeAddress) {
    throw forbiddenError(
      'Entering an address needs the permission Remote desktops: Add and change.',
      'errors.virtualMachines.connectionAddressForbidden'
    )
  }
}

const readConnections = (caller: VirtualMachineCaller, ref: MachineRef) =>
  emptyRequest(connectionsPath(ref), machineConnectionsSchema, scoped(caller))

const storedConnection = async (caller: VirtualMachineCaller, ref: MachineRef, id: string) => {
  const { connections } = await readConnections(caller, ref)
  const stored = connections.find(connection => connection.id === id)
  if (!stored) {
    throw new PublicActionError('The connection no longer exists.', {
      code: 'not_found',
      status: 404,
      messageKey: 'errors.virtualMachines.connectionNotFound'
    })
  }
  return stored
}

const auditDetails = (
  connectionId: string,
  { name, protocol, host, port }: Pick<SaveMachineConnection, 'name' | 'host' | 'port'> & { protocol: string }
) => ({ connectionId, connection: name, protocol, address: host, port })

export const readMachineConnections = async (hostId: string, uuid: string) => {
  const { caller } = await authorizeConnections()
  return readConnections(caller, machineRef(hostId, uuid))
}

export const createMachineConnection = async (hostId: string, uuid: string, input: unknown) => {
  const { caller, typeAddress, user } = await authorizeConnectionChange()
  const ref = machineRef(hostId, uuid)
  const connection = parseRouteInput(saveMachineConnectionSchema, input, 'Check the connection and try again.')
  if (connection.host !== null) assertMayTypeAddress(typeAddress)
  const saved = await jsonRequest(connectionsPath(ref), 'POST', connection, machineConnectionSchema, scoped(caller))
  auditMachineChange(user, 'connection.create', ref, auditDetails(saved.id, saved))
  return saved
}

/** A connection whose address someone else typed can be renamed without the permission, and not pointed elsewhere. */
export const changeMachineConnection = async (hostId: string, uuid: string, idParam: string, input: unknown) => {
  const { caller, typeAddress, user } = await authorizeConnectionChange()
  const ref = machineRef(hostId, uuid)
  const id = parseConnectionId(idParam)
  const connection = parseRouteInput(saveMachineConnectionSchema, input, 'Check the connection and try again.')
  if (connection.host !== null && !typeAddress) {
    const { protocol, host, port } = await storedConnection(caller, ref, id)
    assertMayTypeAddress(protocol === connection.protocol && host === connection.host && port === connection.port)
  }
  const saved = await jsonRequest(connectionPath(ref, id), 'PUT', connection, machineConnectionSchema, scoped(caller))
  auditMachineChange(user, 'connection.update', ref, auditDetails(id, saved))
  return saved
}

export const deleteMachineConnection = async (hostId: string, uuid: string, idParam: string) => {
  const { caller, user } = await authorizeConnectionChange()
  const ref = machineRef(hostId, uuid)
  const id = parseConnectionId(idParam)
  const stored = await storedConnection(caller, ref, id)
  await requestVoid(connectionPath(ref, id), { method: 'DELETE', ...scoped(caller) })
  auditMachineChange(user, 'connection.delete', ref, auditDetails(id, stored))
}

/** Trusts the certificate or host key that the computer offered instead of the one remembered. */
export const trustMachineConnection = async (hostId: string, uuid: string, idParam: string, input: unknown) => {
  const { caller } = await authorizeConnections()
  const user = await getCurrentUser('api')
  const ref = machineRef(hostId, uuid)
  const id = parseConnectionId(idParam)
  const { fingerprint } = parseRouteInput(trustRemoteDesktopSchema, input, 'Invalid fingerprint.')
  const identity = await jsonRequest(
    `${connectionPath(ref, id)}/identity`,
    'PUT',
    { fingerprint },
    remoteDesktopIdentitySchema,
    scoped(caller)
  )
  auditMachineChange(user, 'connection.trust', ref, { connectionId: id, fingerprint })
  return identity
}

/** Connects to the computer up to where a sign-in would start. */
export const checkMachineConnection = async (hostId: string, uuid: string, idParam: string) => {
  const { caller } = await authorizeConnections()
  const path = connectionPath(machineRef(hostId, uuid), parseConnectionId(idParam))
  return emptyRequest(`${path}/check`, remoteDesktopCheckSchema, { method: 'POST', ...scoped(caller) })
}

/** What became of the caller's own last connections. */
export const readMachineConnectionAttempts = async (hostId: string, uuid: string, idParam: string) => {
  const { caller } = await authorizeConnections()
  const path = connectionPath(machineRef(hostId, uuid), parseConnectionId(idParam))
  return emptyRequest(`${path}/attempts`, remoteDesktopAttemptsSchema, scoped(caller))
}

const sessionChoiceSchema = z.strictObject({
  target: remoteDesktopTargetSchema,
  ...createMachineConnectionSessionSchema.shape
})

/**
 * A single-use session for the browser. For RDP it comes with the caller's own saved sign-in, so the answer must not be
 * stored on the way. A sign-in that is typed goes over the session's socket or stays in the browser.
 */
export const mintMachineConnectionSession = async (
  hostId: string,
  uuid: string,
  idParam: string,
  readChoice: () => Promise<unknown>
): Promise<RemoteDesktopTicket> => {
  const authorized = await authorizeConnections()
  const ref = machineRef(hostId, uuid)
  const id = parseConnectionId(idParam)
  const { target, ...choice } = parseRouteInput(sessionChoiceSchema, await readChoice(), 'Invalid connection session.')
  const { session, url } = await mintForBrowser(authorized, async () => {
    const minted = await jsonRequest(
      `${connectionPath(ref, id)}/sessions`,
      'POST',
      choice,
      remoteDesktopSessionSchema,
      scoped(authorized.caller)
    )
    assertSameTarget(target, await storedConnection(authorized.caller, ref, id))
    return minted
  })
  return { url, expiresAt: session.expiresAt, signIn: session.signIn }
}

export type ConnectionSessionParams = { hostId: string; uuid: string; id: string; sessionId: string }

/** The files behind an open SSH session on a connection. Whoever may open the terminal can reach them there too. */
const sessionFiles = async (params: ConnectionSessionParams) => {
  const { caller } = await authorizeConnections()
  const user = await getCurrentUser('api')
  const ref = machineRef(params.hostId, params.uuid)
  const id = parseConnectionId(params.id)
  const sessionId = parseRouteInput(z.uuid(), params.sessionId, 'Invalid session.')
  return {
    target: { path: `${connectionPath(ref, id)}/sessions/${encodePathSegment(sessionId)}/files`, ...scoped(caller) },
    audit: (action: 'connection.download' | 'connection.upload', path: string) =>
      void auditMachineChange(user, action, ref, { connectionId: id, path })
  }
}

export const listConnectionFiles = async (params: ConnectionSessionParams, request: Request) =>
  listMachineFiles((await sessionFiles(params)).target, request)

export const downloadConnectionFile = async (params: ConnectionSessionParams, request: Request) => {
  const { target, audit } = await sessionFiles(params)
  return downloadMachineFile(target, request, path => audit('connection.download', path))
}

export const uploadConnectionFile = async (params: ConnectionSessionParams, request: Request) => {
  const { target, audit } = await sessionFiles(params)
  return uploadMachineFile(target, request, path => audit('connection.upload', path))
}
