import {
  chooseRdpSignInSchema,
  consoleSessionSchema,
  machineRdpCertificateSchema,
  machineRdpInfoSchema,
  rdpAddressSchema,
  rdpSignInSchema,
  type CreateConsoleSession,
  trustRdpCertificateSchema,
  updateRdpAddressSchema
} from '@rebroid/core/virtual-machines/console'
import 'server-only'
import { z } from 'zod'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { forbiddenError } from '@/server/auth/permission-errors'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { requireFeature } from '@/server/orchestrator/features'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest } from '../request'
import { authorizeAdminChange } from './admin-change'
import { authorizeVirtualMachines, virtualMachineCallerHeaders, type VirtualMachineCaller } from './caller'
import type { AuditActor } from '@/server/audit/actor-label'
import type { VmConsoleCapabilities } from '@/shared/permissions/vm-console'

export type MachineRef = { hostId: string; uuid: string }

export const machinePath = ({ hostId, uuid }: MachineRef) =>
  `/virtual-machines/hosts/${encodePathSegment(hostId)}/machines/${encodePathSegment(uuid)}`

const consolePath = (ref: MachineRef) => `${machinePath(ref)}/console`

export const machineRef = (hostId: string, uuid: string): MachineRef => ({
  hostId: parseRouteInput(routeResourceId, hostId, 'Invalid host.'),
  uuid: parseRouteInput(z.uuid(), uuid, 'Invalid machine.')
})

/** RDP and the linked connections control the machine and share its clipboard, so an account needs both. */
export const assertFullConsoleAccess = ({ control, clipboard }: VmConsoleCapabilities) => {
  if (!control || !clipboard) {
    throw forbiddenError(
      'Connecting needs permission to control the machine and use its clipboard.',
      'errors.orchestrator.rdp_needs_full_access'
    )
  }
}

const authorizeRemoteDesktop = async () => {
  const { caller, abilities } = await authorizeVirtualMachines('openConsole')
  assertFullConsoleAccess(abilities.console)
  return caller
}

/**
 * A single-use Remote Desktop session. It comes with the sign-in that the caller saved for the machine, so the answer
 * must not be stored on the way. One that is typed stays in the browser, so none is sent here.
 */
export const createRemoteDesktopSession = (
  caller: VirtualMachineCaller,
  hostId: string,
  uuid: string,
  choice: Omit<CreateConsoleSession, 'protocol'>
) =>
  jsonRequest(
    `${consolePath({ hostId, uuid })}/sessions`,
    'POST',
    { ...choice, protocol: 'rdp' },
    consoleSessionSchema,
    { headers: virtualMachineCallerHeaders(caller) }
  )

/** Whether Remote Desktop of the machine's guest can open, its addresses and its trusted certificate. */
export const readRemoteDesktopInfo = async (hostId: string, uuid: string) => {
  const caller = await authorizeRemoteDesktop()
  return emptyRequest(`${consolePath(machineRef(hostId, uuid))}/rdp`, machineRdpInfoSchema, {
    headers: virtualMachineCallerHeaders(caller)
  })
}

/** Audits a change that a person made to how the machine is reached. */
export const auditMachineChange = (
  actor: AuditActor,
  action: string,
  { hostId, uuid }: MachineRef,
  details: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: actor.id,
    actorLabel: auditActorLabel(actor),
    category: 'virtual_machine',
    action: `virtual_machine.${action}`,
    resourceType: 'virtual_machine',
    resourceId: `${hostId}/${uuid}`,
    details: { hostId, ...details }
  })

/** Trusts the certificate the guest offered instead of the one remembered. */
export const trustRemoteDesktopCertificate = async (hostId: string, uuid: string, input: unknown) => {
  const caller = await authorizeRemoteDesktop()
  const user = await getCurrentUser('api')
  const ref = machineRef(hostId, uuid)
  const { fingerprint } = parseRouteInput(trustRdpCertificateSchema, input, 'Invalid certificate fingerprint.')
  const certificate = await jsonRequest(
    `${consolePath(ref)}/rdp/certificate`,
    'PUT',
    { fingerprint },
    machineRdpCertificateSchema,
    { headers: virtualMachineCallerHeaders(caller) }
  )
  auditMachineChange(user, 'rdp_certificate_trust', ref, { fingerprint })
  return certificate
}

/** Sets where the guest answers Remote Desktop, or with null uses the addresses its host finds. */
export const setRemoteDesktopAddress = async (hostId: string, uuid: string, input: unknown) => {
  const { caller, admin } = await authorizeAdminChange()
  const ref = machineRef(hostId, uuid)
  const { address } = parseRouteInput(updateRdpAddressSchema, input, 'Enter an IP address.')
  const saved = await jsonRequest(`${consolePath(ref)}/rdp/address`, 'PUT', { address }, rdpAddressSchema, {
    headers: virtualMachineCallerHeaders(caller)
  })
  auditMachineChange(admin, 'rdp_address', ref, { address: saved.address })
  return saved
}

/** Uses one of the caller's saved sign-ins for Remote Desktop of the machine from now on, or none. */
export const chooseRemoteDesktopSignIn = async (hostId: string, uuid: string, input: unknown) => {
  const caller = await authorizeRemoteDesktop()
  await requireFeature('feature.remote-desktops', 'api')
  const ref = machineRef(hostId, uuid)
  const choice = parseRouteInput(chooseRdpSignInSchema, input, 'Invalid sign-in.')
  return jsonRequest(`${consolePath(ref)}/rdp/sign-in`, 'PUT', choice, rdpSignInSchema, {
    headers: virtualMachineCallerHeaders(caller)
  })
}
