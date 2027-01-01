'use server'

import {
  acceptHostKeySchema,
  createAgentHostSchema,
  createdHostSchema,
  createSshHostSchema,
  enrolHostSchema,
  hostEnrolmentSchema,
  hostPublicKeySchema,
  hostSchema,
  updateHostSchema
} from '@rebroid/core/virtual-machines/hosts'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { serverAction } from '@/server/actions/server-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { routeResourceId } from '@/server/http/route-input'
import { emptyRequest, jsonRequest, jsonRequestVoid, requestVoid } from '../../request'
import { authorizeAdminChange } from '../admin-change'
import { authorizeHosts } from '../caller'
import { withShownState } from '../host-docker-state'
import { hostPath } from '../paths'
import { readHost } from '../reads'
import type {
  CreateVirtualMachineHostInput,
  VirtualMachineCreatedHost,
  VirtualMachineHost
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

/** For what only libvirt has, such as SSH. */
const authorizeAdmin = async () => (await authorizeAdminChange()).admin
/** For the host itself, which may be there for Docker alone. */
const authorizeHostAdmin = async () => {
  await authorizeHosts()
  return requireActingAdmin('api')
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
      const created = await jsonRequest('/virtual-machines/hosts', 'POST', parsed, createdHostSchema)
      recordHostEvent(admin, 'create', created.host, { kind: created.host.kind })
      return { ...created, host: await shown(created.host) }
    },
    { fallbackMessage: 'Could not add the host.' }
  )

/** Makes a new command for the host's agent. An older command stops working at once; the current agent or SSH does not. */
export const enrolHostAction = serverAction({
  access: authorizeHostAdmin,
  input: enrolHostSchema.extend({ hostId }),
  invalid: agentAddressMessages,
  run: async ({ hostId: id, address, docker }, admin) => {
    const enrolment = await jsonRequest(`${hostPath(id)}/enrolment`, 'POST', { address, docker }, hostEnrolmentSchema)
    recordHostEvent(admin, 'enrol', { id })
    return enrolment
  },
  failure: 'Could not create the command.'
})

/** The key of a host changes only with `acceptHostKeyAction`. */
export const updateHostAction = serverAction({
  access: authorizeHostAdmin,
  input: updateHostSchema
    .omit({ hostKeyFingerprint: true })
    .extend({ hostId })
    .refine(input => Object.keys(input).length > 1, 'Change at least one field.'),
  invalid: sshMessages,
  run: async ({ hostId: id, ...changes }, admin) => {
    const host = await jsonRequest(hostPath(id), 'PATCH', changes, hostSchema)
    recordHostEvent(admin, 'update', host, { fields: Object.keys(changes) })
    return shown(host)
  },
  failure: 'Could not save the host.'
})

export const setHostsEnabledAction = async (ids: string[], enabled: boolean) =>
  runBulk(ids, id => updateHostAction({ hostId: id, enabled }))

/** Pins the key the host presents. `fingerprint` is the one the admin was shown, so a later change is not accepted. */
export const acceptHostKeyAction = serverAction({
  access: authorizeAdmin,
  input: acceptHostKeySchema.extend({ hostId }),
  run: async ({ hostId: id, fingerprint }, admin) => {
    await jsonRequestVoid(`${hostPath(id)}/accept-host-key`, 'POST', { fingerprint })
    recordHostEvent(admin, 'accept_host_key', { id }, { fingerprint })
    return readHost(id)
  },
  failure: 'Could not accept the host key.'
})

/**
 * Generates a new key pair. The old key stays in use until a connection with the new one succeeds.
 * A 503 `host_key_unavailable` means the keyring cannot store a key; the host keeps its old one.
 */
export const rekeyHostAction = serverAction({
  access: authorizeAdmin,
  input: hostId,
  run: async (id, admin) => {
    const key = await emptyRequest(`${hostPath(id)}/rekey`, hostPublicKeySchema, { method: 'POST' })
    recordHostEvent(admin, 'rekey', { id })
    return key
  },
  failure: 'Could not generate a new key.'
})

/** Makes the host's connection attempt now. The answer is the host after that attempt, connected or not. */
export const reconnectHostAction = serverAction({
  access: authorizeAdmin,
  input: hostId,
  run: async (id, admin) => {
    const host = await emptyRequest(`${hostPath(id)}/reconnect`, hostSchema, { method: 'POST' })
    recordHostEvent(admin, 'reconnect', host, { state: host.state.state })
    return host
  },
  failure: 'Could not reach the host.'
})

export const reconnectHostsAction = async (ids: string[]) => runBulk(ids, reconnectHostAction)

export const removeHostAction = serverAction({
  access: authorizeHostAdmin,
  input: hostId,
  run: async (id, admin) => {
    await requestVoid(hostPath(id), { method: 'DELETE' })
    recordHostEvent(admin, 'delete', { id })
  },
  failure: 'Could not remove the host.'
})
