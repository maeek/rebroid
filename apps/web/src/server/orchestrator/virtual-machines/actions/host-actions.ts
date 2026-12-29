'use server'

import {
  acceptHostKeySchema,
  createAgentHostSchema,
  createSshHostSchema,
  enrolHostSchema,
  updateHostSchema
} from '@rebroid/core/virtual-machines/hosts'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { routeResourceId } from '@/server/http/route-input'
import { authorizeAdminChange } from '../admin-change'
import { authorizeHosts } from '../caller'
import { orchestratorVirtualMachinesClient as client } from '../client'
import { withShownState } from '../host-docker-state'
import { readHost } from '../reads'
import type {
  CreateVirtualMachineHostInput,
  UpdateVirtualMachineHostInput,
  VirtualMachineCreatedHost,
  VirtualMachineHost,
  VirtualMachineHostEnrolment,
  VirtualMachineHostPublicKey
} from '@/shared/contracts/virtual-machines'

const hostId = routeResourceId
const agentAddressMessages = {
  fieldMessages: { address: 'Enter the address of Rebroid, such as https://rebroid.example.com.' }
}
const sshMessages = {
  fieldMessages: {
    address: 'Enter a host name or an IP address.',
    username: 'Use letters, digits, dots, dashes and underscores.',
    hostKeyFingerprint: 'Enter the fingerprint as ssh-keygen prints it, starting with SHA256:.'
  }
}

const enrolInput = enrolHostSchema.extend({ hostId })
/** The key of a host changes only with `acceptHostKeyAction`. */
const hostChanges = updateHostSchema
  .omit({ hostKeyFingerprint: true })
  .refine(changes => Object.keys(changes).length > 0, 'Change at least one field.')
const acceptInput = acceptHostKeySchema.extend({ hostId })
const hostOnly = z.strictObject({ hostId })

/** For what only libvirt has, such as SSH. */
const authorizeAdmin = async () => (await authorizeAdminChange()).admin
/** For the host itself, which may be there for Docker alone. */
const authorizeHostAdmin = async () => {
  await authorizeHosts()
  return requireAdmin('api')
}
const shown = async (host: VirtualMachineHost) => (await withShownState([host]))[0] ?? host

const recordHostEvent = (
  admin: Awaited<ReturnType<typeof authorizeAdmin>>,
  action: 'create' | 'enrol' | 'update' | 'accept_host_key' | 'rekey' | 'reconnect' | 'delete',
  host: { id: string; name?: string },
  details?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'virtual_machine',
    action: `virtual_machine_host.${action}`,
    resourceType: 'virtual_machine_host',
    resourceId: host.id,
    resourceLabel: host.name,
    details
  })

/** Adds a host. The answer carries the command that starts its agent, or the key to authorize for SSH. */
export const createHostAction = async (input: CreateVirtualMachineHostInput) =>
  runSafeAction<VirtualMachineCreatedHost>(
    async () => {
      const admin = await (input.kind === 'ssh' ? authorizeAdmin() : authorizeHostAdmin())
      const parsed =
        input.kind === 'ssh'
          ? parseActionInput(createSshHostSchema, input, sshMessages)
          : parseActionInput(createAgentHostSchema, input, agentAddressMessages)
      const created = await client.createHost(parsed)
      recordHostEvent(admin, 'create', created.host, { kind: created.host.kind })
      return { ...created, host: await shown(created.host) }
    },
    { fallbackMessage: 'Could not add the host.' }
  )

/** Makes a new command for the host's agent. An older command stops working at once; the current agent or SSH does not. */
export const enrolHostAction = async (id: string, address: string, docker: boolean) =>
  runSafeAction<VirtualMachineHostEnrolment>(
    async () => {
      const admin = await authorizeHostAdmin()
      const parsed = parseActionInput(enrolInput, { hostId: id, address, docker }, agentAddressMessages)
      const enrolment = await client.enrolHost(parsed.hostId, parsed.address, parsed.docker)
      recordHostEvent(admin, 'enrol', { id: parsed.hostId })
      return enrolment
    },
    { fallbackMessage: 'Could not create the command.' }
  )

export const updateHostAction = async (id: string, changes: UpdateVirtualMachineHostInput) =>
  runSafeAction<VirtualMachineHost>(
    async () => {
      const admin = await authorizeHostAdmin()
      const parsed = parseActionInput(hostOnly, { hostId: id })
      const input = parseActionInput(hostChanges, changes, sshMessages)
      const host = await client.updateHost(parsed.hostId, input)
      recordHostEvent(admin, 'update', host, { fields: Object.keys(input) })
      return shown(host)
    },
    { fallbackMessage: 'Could not save the host.' }
  )

export const setHostsEnabledAction = async (ids: string[], enabled: boolean) =>
  runBulk(ids, id => updateHostAction(id, { enabled }))

/** Pins the key the host presents. `fingerprint` is the one the admin was shown, so a later change is not accepted. */
export const acceptHostKeyAction = async (id: string, fingerprintValue: string) =>
  runSafeAction<VirtualMachineHost>(
    async () => {
      const admin = await authorizeAdmin()
      const parsed = parseActionInput(acceptInput, { hostId: id, fingerprint: fingerprintValue })
      await client.acceptHostKey(parsed.hostId, parsed.fingerprint)
      recordHostEvent(admin, 'accept_host_key', { id: parsed.hostId }, { fingerprint: parsed.fingerprint })
      return readHost(parsed.hostId)
    },
    { fallbackMessage: 'Could not accept the host key.' }
  )

/** A 503 `host_key_unavailable` means the keyring cannot store a key; the host keeps its old one. */
export const rekeyHostAction = async (id: string) =>
  runSafeAction<VirtualMachineHostPublicKey>(
    async () => {
      const admin = await authorizeAdmin()
      const parsed = parseActionInput(hostOnly, { hostId: id })
      const key = await client.rekeyHost(parsed.hostId)
      recordHostEvent(admin, 'rekey', { id: parsed.hostId })
      return key
    },
    { fallbackMessage: 'Could not generate a new key.' }
  )

/** Makes the host's connection attempt now. The answer is the host after that attempt, connected or not. */
export const reconnectHostAction = async (id: string) =>
  runSafeAction<VirtualMachineHost>(
    async () => {
      const admin = await authorizeAdmin()
      const parsed = parseActionInput(hostOnly, { hostId: id })
      const host = await client.reconnectHost(parsed.hostId)
      recordHostEvent(admin, 'reconnect', host, { state: host.state.state })
      return host
    },
    { fallbackMessage: 'Could not reach the host.' }
  )

export const reconnectHostsAction = async (ids: string[]) => runBulk(ids, reconnectHostAction)

export const removeHostAction = async (id: string) =>
  runSafeAction<void>(
    async () => {
      const admin = await authorizeHostAdmin()
      const parsed = parseActionInput(hostOnly, { hostId: id })
      await client.removeHost(parsed.hostId)
      recordHostEvent(admin, 'delete', { id: parsed.hostId })
    },
    { fallbackMessage: 'Could not remove the host.' }
  )
