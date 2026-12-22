'use server'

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

const address = z.string().trim().min(1).max(45)
const nullableText = (max: number) => z.string().trim().max(max).nullable()
const count = z.number().int().min(0).max(4_294_967_295)
const rate = z.strictObject({ average: count, peak: count.nullable(), burst: count.nullable() })
const bandwidth = z.strictObject({ inbound: rate.nullable(), outbound: rate.nullable() })
const settingsInput = z.strictObject({
  forward: z.strictObject({
    mode: z.enum(['isolated', 'nat', 'route', 'open', 'bridge', 'private', 'vepa', 'passthrough']),
    device: nullableText(15),
    interfaces: z.array(z.string().trim().min(1).max(15)).max(64),
    natPorts: z.strictObject({ start: count, end: count }).nullable()
  }),
  bridge: z.strictObject({ name: nullableText(15), stp: z.boolean(), delay: count.nullable() }),
  mtu: count.nullable(),
  domain: z.strictObject({ name: nullableText(253), localOnly: z.boolean() }),
  ips: z
    .array(
      z.strictObject({
        family: z.enum(['ipv4', 'ipv6']),
        address,
        prefix: z.number().int().min(0).max(128),
        dhcp: z
          .strictObject({
            ranges: z.array(z.strictObject({ start: address, end: address })).max(1024),
            hosts: z.array(z.strictObject({ mac: nullableText(17), name: nullableText(253), ip: address })).max(1024)
          })
          .nullable()
      })
    )
    .max(16),
  dns: z.strictObject({
    enabled: z.boolean(),
    forwarders: z.array(address).max(16),
    hosts: z
      .array(z.strictObject({ ip: address, hostnames: z.array(z.string().trim().min(1).max(253)).max(32) }))
      .max(1024)
  }),
  portGroups: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(63),
        isDefault: z.boolean(),
        vlanTag: count.nullable(),
        bandwidth: bandwidth.nullable()
      })
    )
    .max(256),
  bandwidth
})
const configInput = target.extend({
  change: z.union([
    z.strictObject({ expectedRevision: z.string().min(1).max(64), settings: settingsInput }),
    z.strictObject({ expectedRevision: z.string().min(1).max(64), xml: z.string().min(1).max(1_048_576) })
  ])
})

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
      const input = parseActionInput(configInput, { hostId, uuid, change })
      const updated = await client.updateNetworkConfig(account.caller, input.hostId, input.uuid, input.change)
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
      const created = await client.createNetwork(account.caller, host.hostId, parseActionInput(createInput, input))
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
