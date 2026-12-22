'use server'

import {
  createNetworkSchema,
  setNetworkAutostartSchema,
  updateNetworkConfigSchema
} from '@rebroid/core/virtual-machines/networks'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { authorizeAdminChange, recordInventoryChange } from '../admin-change'
import { orchestratorVirtualMachinesClient as client } from '../client'
import { readNetworkMachines } from '../reads'
import type {
  CreateVirtualMachineNetworkInput,
  VirtualMachineNetworkAction,
  VirtualMachineNetworkActionResponse,
  VirtualMachineNetworkConfigChange,
  VirtualMachineNetworkConfigUpdate,
  VirtualMachineNetworkCreateResponse
} from '@/shared/contracts/virtual-machines'

const target = z.strictObject({ hostId: routeResourceId, uuid: z.uuid() })
const autostartInput = target.extend(setNetworkAutostartSchema.shape)
const hostOnly = z.strictObject({ hostId: routeResourceId })
const attachedInput = target.pick({ hostId: true }).extend({ networkName: z.string().min(1).max(255) })
/** A change has either settings or XML. Each is parsed on its own: a union does not tell which field it refused. */
const settingsChange = updateNetworkConfigSchema.omit({ xml: true }).required()
const xmlChange = updateNetworkConfigSchema.omit({ settings: true }).required()

const failures = {
  start: 'Could not start the network.',
  stop: 'Could not stop the network.',
  restart: 'Could not restart the network.'
} as const satisfies Record<VirtualMachineNetworkAction, string>

type NetworkTarget = z.infer<typeof target>

const ref = ({ hostId, uuid }: NetworkTarget) => ({ hostId, id: uuid })

const runNetworkAction = (action: VirtualMachineNetworkAction, network: NetworkTarget) =>
  runSafeAction<VirtualMachineNetworkActionResponse>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(target, network)
      const changed = await client.runNetworkAction(account.caller, input.hostId, input.uuid, action)
      recordInventoryChange(account, `network.${action}`, { ...ref(input), name: changed.network.name })
      return changed
    },
    { fallbackMessage: failures[action] }
  )

/** Starts inactive networks. Administrators only. */
export const startVirtualMachineNetworksAction = async (networks: NetworkTarget[]) =>
  runBulk(networks, network => runNetworkAction('start', network))

/** Stops active networks; machines attached to them lose their connection. Administrators only. */
export const stopVirtualMachineNetworksAction = async (networks: NetworkTarget[]) =>
  runBulk(networks, network => runNetworkAction('stop', network))

/** Stops and starts active networks, so they run their stored definition. Attached machines lose their connection briefly. */
export const restartVirtualMachineNetworksAction = async (networks: NetworkTarget[]) =>
  runBulk(networks, network => runNetworkAction('restart', network))

/**
 * Stores new settings or XML for a network, checked against the revision the editor read. A running network takes
 * lease, range, DNS host and port group changes at once and the rest when it restarts. Administrators only.
 */
export const updateVirtualMachineNetworkConfigAction = async (
  hostId: string,
  uuid: string,
  change: VirtualMachineNetworkConfigChange
) =>
  runSafeAction<VirtualMachineNetworkConfigUpdate>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(target, { hostId, uuid })
      const parsed = parseActionInput(change?.xml === undefined ? settingsChange : xmlChange, change)
      const updated = await client.updateNetworkConfig(account.caller, input.hostId, input.uuid, parsed)
      recordInventoryChange(account, 'network.update', { ...ref(input), name: updated.config.name })
      return updated
    },
    { fallbackMessage: 'Could not save the network settings.' }
  )

export const setVirtualMachineNetworkAutostartAction = async (hostId: string, uuid: string, enabled: boolean) =>
  runSafeAction<VirtualMachineNetworkActionResponse>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(autostartInput, { hostId, uuid, enabled })
      const changed = await client.setNetworkAutostart(account.caller, input.hostId, input.uuid, input.enabled)
      recordInventoryChange(
        account,
        'network.autostart',
        { ...ref(input), name: changed.network.name },
        { enabled: input.enabled }
      )
      return changed
    },
    { fallbackMessage: 'Could not change autostart.' }
  )

/** Defines a NAT or isolated network and optionally autostarts and starts it. Administrators only. */
export const createVirtualMachineNetworkAction = async (hostId: string, input: CreateVirtualMachineNetworkInput) =>
  runSafeAction<VirtualMachineNetworkCreateResponse>(
    async () => {
      const account = await authorizeAdminChange()
      const host = parseActionInput(hostOnly, { hostId })
      const created = await client.createNetwork(
        account.caller,
        host.hostId,
        parseActionInput(createNetworkSchema, input)
      )
      recordInventoryChange(account, 'network.create', { ...ref(created.network), name: created.network.name })
      return created
    },
    { fallbackMessage: 'Could not create the network. Check that its name is not already in use.' }
  )

const removeNetwork = (network: NetworkTarget) =>
  runSafeAction<void>(
    async () => {
      const account = await authorizeAdminChange()
      const input = parseActionInput(target, network)
      await client.removeNetwork(account.caller, input.hostId, input.uuid)
      recordInventoryChange(account, 'network.delete', ref(input))
    },
    { fallbackMessage: 'Could not delete the network. Stop it first.' }
  )

/** Removes the definitions of stopped networks. Administrators only. */
export const removeVirtualMachineNetworksAction = async (networks: NetworkTarget[]) => runBulk(networks, removeNetwork)

const readAttachedMachines = (network: z.infer<typeof attachedInput>) =>
  runSafeAction<string[]>(
    async () => {
      const input = parseActionInput(attachedInput, network)
      const machines = await readNetworkMachines(input.hostId, input.networkName)
      return machines.map(machine => machine.displayName ?? machine.name)
    },
    { fallbackMessage: 'Could not check the machines attached to the network.' }
  )

/** The names of the machines with an interface on each network, for the warning before the networks are deleted. */
export const readNetworksAttachedMachinesAction = async (networks: { hostId: string; networkName: string }[]) =>
  runBulk(networks, readAttachedMachines)
