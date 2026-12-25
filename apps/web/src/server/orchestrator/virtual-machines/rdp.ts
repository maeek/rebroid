import {
  consoleSessionSchema,
  machineRdpCertificateSchema,
  machineRdpInfoSchema,
  rdpAddressSchema,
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

/** A single-use Remote Desktop session. The guest's sign-in stays in the browser, so none is sent here. */
export const createRemoteDesktopSession = (
  caller: VirtualMachineCaller,
  hostId: string,
  uuid: string,
  capabilities: VmConsoleCapabilities,
  duringAutomation: boolean
) =>
  jsonRequest(
    `${consolePath({ hostId, uuid })}/sessions`,
    'POST',
    { capabilities, protocol: 'rdp', duringAutomation },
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
