import {
  createNetworkSchema,
  networkConfigSchema,
  networkConfigUpdateResponseSchema,
  networkDhcpLeaseListSchema,
  networkListSchema,
  networkSchema,
  setNetworkAutostartSchema,
  updateNetworkConfigSchema
} from '@rebroid/core/virtual-machines/networks'
import { z } from 'zod'
import {
  createVirtualMachineNetworkAction,
  removeVirtualMachineNetworksAction,
  restartVirtualMachineNetworksAction,
  setVirtualMachineNetworkAutostartAction,
  startVirtualMachineNetworksAction,
  stopVirtualMachineNetworksAction,
  updateVirtualMachineNetworkConfigAction
} from '@/server/orchestrator/virtual-machines/actions/network-actions'
import {
  readNetworkConfig,
  readNetworkDhcpLeases,
  readNetworkMachines,
  readNetworks
} from '@/server/orchestrator/virtual-machines/reads'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { oneResult } from './one-result'
import { resource, type OperationContext } from './operation'
import { done, doneAfter, resultOf } from './virtual-machine-view'

const hosts = resource('hosts:read', 'hosts:write')
const networkPath = '/hosts/{hostId}/networks/{uuid}'

const networkView = z.object(networkSchema.shape)
const networkDetails = z.object({
  ...networkConfigSchema.shape,
  machines: z
    .array(z.object({ uuid: z.string(), name: z.string() }))
    .describe('The virtual machines with an interface on the network.')
})

const target = ({ params }: OperationContext) => ({ hostId: params.hostId, uuid: params.uuid })

export const hostNetworkOperations = [
  hosts.get(
    '/hosts/{hostId}/networks',
    'List the virtual networks of a host',
    {
      assistant: { rule: 'host.read', name: 'hostNetwork.list' },
      response: z.object(networkListSchema.shape)
    },
    ({ params }) => readNetworks(params.hostId)
  ),
  hosts.get(
    networkPath,
    'Read a virtual network',
    {
      assistant: { rule: 'host.read', name: 'hostNetwork.get' },
      description: 'The stored settings, with the revision that a change has to send back.',
      response: networkDetails
    },
    async ({ params }) => {
      const config = await readNetworkConfig(params.hostId, params.uuid)
      const machines = await readNetworkMachines(params.hostId, config.name)
      return {
        ...config,
        machines: machines.map(machine => ({ uuid: machine.uuid, name: virtualMachineName(machine) }))
      }
    }
  ),
  hosts.get(
    `${networkPath}/leases`,
    'List the DHCP leases of a virtual network',
    {
      assistant: { rule: 'host.read', name: 'hostNetwork.listLeases' },
      response: z.object(networkDhcpLeaseListSchema.shape)
    },
    async ({ params }) => ({ leases: await readNetworkDhcpLeases(params.hostId, params.uuid) })
  ),
  hosts.post(
    '/hosts/{hostId}/networks',
    'Create a virtual network',
    {
      assistant: { rule: 'host.write', name: 'hostNetwork.create' },
      body: z.strictObject(createNetworkSchema.shape),
      response: z.object({
        network: networkView,
        incomplete: z
          .array(z.enum(['start', 'autostart']))
          .describe('The steps that failed after the network was created.')
      }),
      status: 201
    },
    ({ params }, body) => resultOf(createVirtualMachineNetworkAction({ hostId: params.hostId, ...body }))
  ),
  hosts.patch(
    networkPath,
    'Change the settings of a virtual network',
    {
      assistant: { rule: 'host.write', name: 'hostNetwork.update' },
      description:
        'Send the revision from reading the network, and either all of its settings or its XML. The answer says whether a running network has to restart for the change.',
      body: z.strictObject(updateNetworkConfigSchema.shape),
      response: z.object(networkConfigUpdateResponseSchema.shape)
    },
    ({ params }, body) => resultOf(updateVirtualMachineNetworkConfigAction(params.hostId, params.uuid, body))
  ),
  hosts.patch(
    `${networkPath}/autostart`,
    'Set whether a virtual network starts with its host',
    {
      assistant: { rule: 'host.write', name: 'hostNetwork.setAutostart' },
      body: z.strictObject(setNetworkAutostartSchema.shape),
      response: networkView
    },
    async (ctx, { enabled }) =>
      (await resultOf(setVirtualMachineNetworkAutostartAction({ ...target(ctx), enabled }))).network
  ),
  hosts.post(
    `${networkPath}/start`,
    'Start a virtual network',
    { assistant: { rule: 'host.write', name: 'hostNetwork.start' }, response: networkView },
    async ctx => (await resultOf(oneResult(startVirtualMachineNetworksAction([target(ctx)])))).network
  ),
  hosts.post(
    `${networkPath}/stop`,
    'Stop a virtual network',
    {
      assistant: { rule: 'host.write', name: 'hostNetwork.stop' },
      description: 'Its virtual machines lose their connection until it runs again.',
      response: networkView
    },
    async ctx => (await resultOf(oneResult(stopVirtualMachineNetworksAction([target(ctx)])))).network
  ),
  hosts.post(
    `${networkPath}/restart`,
    'Restart a virtual network',
    {
      assistant: { rule: 'host.write', name: 'hostNetwork.restart' },
      description: 'Applies its stored settings. Its virtual machines lose their connection for a moment.',
      response: networkView
    },
    async ctx => (await resultOf(oneResult(restartVirtualMachineNetworksAction([target(ctx)])))).network
  ),
  hosts.delete(
    networkPath,
    'Delete a virtual network',
    {
      assistant: { rule: 'host.remove', name: 'hostNetwork.delete', losesData: true },
      description:
        'The network has to be stopped. Virtual machines that use it do not start until they get another one.',
      response: done
    },
    ctx => doneAfter(oneResult(removeVirtualMachineNetworksAction([target(ctx)])))
  )
]
