'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from '../caller'
import { orchestratorVirtualMachinesClient as client } from '../client'
import { readHost } from '../reads'
import type {
  CreateRemoteHostInput,
  UpdateRemoteHostInput,
  VirtualMachineCreatedHost,
  VirtualMachineHost,
  VirtualMachineHostPublicKey
} from '@/shared/contracts/virtual-machines'

const hostId = routeResourceId
const hostName = z.string().trim().min(1).max(80)
const address = z.string().trim().min(1).max(255).regex(/^\S+$/)
const port = z.number().int().min(1).max(65_535)
const username = z.string().trim().min(1).max(64).regex(/^\S+$/)
const poolSize = z.number().int().min(1).max(4)
const fingerprint = z.string().trim().min(1).max(200)

const createInput = z.strictObject({
  name: hostName,
  address,
  port: port.optional(),
  username,
  enabled: z.boolean().optional(),
  poolSize: poolSize.optional(),
  hostKeyFingerprint: fingerprint.optional()
})

const updateInput = z.strictObject({
  hostId,
  changes: z
    .strictObject({
      name: hostName,
      address,
      port,
      username,
      enabled: z.boolean(),
      poolSize,
      hostKeyFingerprint: fingerprint
    })
    .partial()
    .refine(changes => Object.keys(changes).length > 0, 'Change at least one field.')
})

const acceptInput = z.strictObject({ hostId, fingerprint })
const hostOnly = z.strictObject({ hostId })

/** Hosts are managed while the feature is off too: the first remote host is what makes it available. */
const authorizeAdmin = () => authorizeVirtualMachines('admin', { ignoreFeature: true })

/** Adds a remote host. The answer carries the new key, which the admin authorizes on the host. */
export const createHostAction = async (input: CreateRemoteHostInput) =>
  runSafeAction<VirtualMachineCreatedHost>(
    async () => {
      await authorizeAdmin()
      const parsed = parseActionInput(createInput, input)
      return client.createHost(parsed)
    },
    { fallbackMessage: 'Could not add the host.' }
  )

export const updateHostAction = async (id: string, changes: UpdateRemoteHostInput) =>
  runSafeAction<VirtualMachineHost>(
    async () => {
      await authorizeAdmin()
      const parsed = parseActionInput(updateInput, { hostId: id, changes })
      return client.updateHost(parsed.hostId, parsed.changes)
    },
    { fallbackMessage: 'Could not save the host.' }
  )

/** Pins the key the host presents. `fingerprint` is the one the admin was shown, so a later change is not accepted. */
export const acceptHostKeyAction = async (id: string, fingerprintValue: string) =>
  runSafeAction<VirtualMachineHost>(
    async () => {
      await authorizeAdmin()
      const parsed = parseActionInput(acceptInput, { hostId: id, fingerprint: fingerprintValue })
      await client.acceptHostKey(parsed.hostId, parsed.fingerprint)
      return readHost(parsed.hostId)
    },
    { fallbackMessage: 'Could not accept the host key.' }
  )

/** A 503 `host_key_unavailable` means the keyring cannot store a key; the host keeps its old one. */
export const rekeyHostAction = async (id: string) =>
  runSafeAction<VirtualMachineHostPublicKey>(
    async () => {
      await authorizeAdmin()
      const parsed = parseActionInput(hostOnly, { hostId: id })
      return client.rekeyHost(parsed.hostId)
    },
    { fallbackMessage: 'Could not generate a new key.' }
  )

/** Makes the host's connection attempt now. The answer is the host after that attempt, connected or not. */
export const reconnectHostAction = async (id: string) =>
  runSafeAction<VirtualMachineHost>(
    async () => {
      await authorizeAdmin()
      const parsed = parseActionInput(hostOnly, { hostId: id })
      return client.reconnectHost(parsed.hostId)
    },
    { fallbackMessage: 'Could not reach the host.' }
  )

export const removeHostAction = async (id: string) =>
  runSafeAction<void>(
    async () => {
      await authorizeAdmin()
      const parsed = parseActionInput(hostOnly, { hostId: id })
      await client.removeHost(parsed.hostId)
    },
    { fallbackMessage: 'Could not remove the host.' }
  )
