'use server'

import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { routeResourceId } from '@/server/http/route-input'
import { isAgentAddress } from '@/shared/model/virtual-machines/agent-address'
import { authorizeAdminChange } from '../admin-change'
import { orchestratorVirtualMachinesClient as client } from '../client'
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
const hostName = z.string().trim().min(1).max(80)
/** Where an agent reaches this instance. */
const agentAddress = z.string().trim().refine(isAgentAddress)
const agentAddressMessages = {
  fieldMessages: { address: 'Enter a host name or an IP address, with a port if needed.' }
}
/** Where Rebroid reaches an SSH host. These accept what the orchestrator does, so that a mistake shows at its field. */
const sshAddress = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[A-Za-z0-9._:%-]+$/)
const port = z.number().int().min(1).max(65_535)
const username = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._][A-Za-z0-9._-]*$/)
const knownFingerprint = z
  .string()
  .trim()
  .regex(/^SHA256:[A-Za-z0-9+/]{43}$/)
const sshMessages = {
  fieldMessages: {
    address: 'Enter a host name or an IP address.',
    username: 'Use letters, digits, dots, dashes and underscores.',
    hostKeyFingerprint: 'Enter the fingerprint as ssh-keygen prints it, starting with SHA256:.'
  }
}
const fingerprint = z.string().trim().min(1).max(200)

const createAgentInput = z.strictObject({ kind: z.literal('agent'), name: hostName, address: agentAddress })
const createSshInput = z.strictObject({
  kind: z.literal('ssh'),
  name: hostName,
  address: sshAddress,
  port,
  username,
  hostKeyFingerprint: knownFingerprint.optional()
})
const enrolInput = z.strictObject({ hostId, address: agentAddress })
const hostChanges = z
  .strictObject({ name: hostName, enabled: z.boolean(), address: sshAddress, port, username })
  .partial()
  .refine(changes => Object.keys(changes).length > 0, 'Change at least one field.')
const acceptInput = z.strictObject({ hostId, fingerprint })
const hostOnly = z.strictObject({ hostId })

const authorizeAdmin = async () => (await authorizeAdminChange()).admin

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
      const admin = await authorizeAdmin()
      const parsed =
        input.kind === 'ssh'
          ? parseActionInput(createSshInput, input, sshMessages)
          : parseActionInput(createAgentInput, input, agentAddressMessages)
      const created = await client.createHost(parsed)
      recordHostEvent(admin, 'create', created.host, { kind: created.host.kind })
      return created
    },
    { fallbackMessage: 'Could not add the host.' }
  )

/** Makes a new command for the host's agent. An older command stops working at once; the current agent or SSH does not. */
export const enrolHostAction = async (id: string, address: string) =>
  runSafeAction<VirtualMachineHostEnrolment>(
    async () => {
      const admin = await authorizeAdmin()
      const parsed = parseActionInput(enrolInput, { hostId: id, address }, agentAddressMessages)
      const enrolment = await client.enrolHost(parsed.hostId, parsed.address)
      recordHostEvent(admin, 'enrol', { id: parsed.hostId })
      return enrolment
    },
    { fallbackMessage: 'Could not create the command.' }
  )

export const updateHostAction = async (id: string, changes: UpdateVirtualMachineHostInput) =>
  runSafeAction<VirtualMachineHost>(
    async () => {
      const admin = await authorizeAdmin()
      const parsed = parseActionInput(hostOnly, { hostId: id })
      const input = parseActionInput(hostChanges, changes, sshMessages)
      const host = await client.updateHost(parsed.hostId, input)
      recordHostEvent(admin, 'update', host, { fields: Object.keys(input) })
      return host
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
      const admin = await authorizeAdmin()
      const parsed = parseActionInput(hostOnly, { hostId: id })
      await client.removeHost(parsed.hostId)
      recordHostEvent(admin, 'delete', { id: parsed.hostId })
    },
    { fallbackMessage: 'Could not remove the host.' }
  )
