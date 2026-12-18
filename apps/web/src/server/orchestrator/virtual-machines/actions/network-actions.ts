'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from '../caller'
import { orchestratorVirtualMachinesClient as client } from '../client'
import { readNetworkMachines } from '../reads'
import type {
  CreateVirtualMachineNetworkInput,
  VirtualMachineNetworkAction,
  VirtualMachineNetworkActionResponse,
  VirtualMachineNetworkCreateResponse
} from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })
const autostartInput = target.extend({ enabled: z.boolean() })

const ipv4Text = z.string().trim().min(1).max(15)
const createInput = z.strictObject({
  name: z.string().trim().min(1).max(63),
  forward: z.enum(['nat', 'isolated']),
  bridge: z.string().trim().min(1).max(15).nullish(),
  ipv4: z.strictObject({
    address: ipv4Text,
    prefix: z.number().int().min(8).max(30),
    dhcp: z.strictObject({ start: ipv4Text, end: ipv4Text }).nullish()
  }),
  autostart: z.boolean(),
  start: z.boolean()
})
const hostOnly = z.strictObject({ hostId: routeResourceId })
const attachedInput = target.pick({ hostId: true }).extend({ networkName: z.string().min(1).max(63) })

const failures = {
  start: 'Could not start the network.',
  stop: 'Could not stop the network.'
} as const satisfies Record<VirtualMachineNetworkAction, string>

const runNetworkAction = (action: VirtualMachineNetworkAction, hostId: string, uuid: string) =>
  runSafeAction<VirtualMachineNetworkActionResponse>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target, { hostId, uuid })
      return client.runNetworkAction(caller, input.hostId, input.uuid, action)
    },
    { fallbackMessage: failures[action] }
  )

/** Starts an inactive network. Administrators only. */
export const startVirtualMachineNetworkAction = async (hostId: string, uuid: string) =>
  runNetworkAction('start', hostId, uuid)

/** Stops an active network; machines attached to it lose their connection. Administrators only. */
export const stopVirtualMachineNetworkAction = async (hostId: string, uuid: string) =>
  runNetworkAction('stop', hostId, uuid)

export const setVirtualMachineNetworkAutostartAction = async (hostId: string, uuid: string, enabled: boolean) =>
  runSafeAction<VirtualMachineNetworkActionResponse>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(autostartInput, { hostId, uuid, enabled })
      return client.setNetworkAutostart(caller, input.hostId, input.uuid, input.enabled)
    },
    { fallbackMessage: 'Could not change autostart.' }
  )

/** Defines a NAT or isolated network and optionally autostarts and starts it. Administrators only. */
export const createVirtualMachineNetworkAction = async (hostId: string, input: CreateVirtualMachineNetworkInput) =>
  runSafeAction<VirtualMachineNetworkCreateResponse>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const host = parseActionInput(hostOnly, { hostId })
      return client.createNetwork(caller, host.hostId, parseActionInput(createInput, input))
    },
    { fallbackMessage: 'Could not create the network. Check that its name is not already in use.' }
  )

/** Removes the definition of a stopped network. Administrators only. */
export const removeVirtualMachineNetworkAction = async (hostId: string, uuid: string) =>
  runSafeAction<void>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(target, { hostId, uuid })
      await client.removeNetwork(caller, input.hostId, input.uuid)
    },
    { fallbackMessage: 'Could not delete the network. Stop it first.' }
  )

/** The names of the machines with an interface on the network, for the warning before it is deleted. */
export const readNetworkAttachedMachinesAction = async (hostId: string, networkName: string) =>
  runSafeAction<string[]>(
    async () => {
      const input = parseActionInput(attachedInput, { hostId, networkName })
      const machines = await readNetworkMachines(input.hostId, input.networkName)
      return machines.map(machine => machine.displayName ?? machine.name)
    },
    { fallbackMessage: 'Could not check the machines attached to the network.' }
  )
