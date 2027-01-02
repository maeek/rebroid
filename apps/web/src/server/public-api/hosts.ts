import {
  createAgentHostSchema,
  enrolHostSchema,
  hostEnrolmentSchema,
  hostSchema,
  updateHostSchema
} from '@rebroid/core/virtual-machines/hosts'
import { z } from 'zod'
import { readHostMetrics } from '@/server/orchestrator/platform/metric-reads'
import {
  createHostAction,
  enrolHostAction,
  reconnectHostAction,
  removeHostAction,
  updateHostAction
} from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { readHost, readHostResources, readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { hostNetworkOperations } from './host-networks'
import { hostStorageOperations } from './host-storage'
import { resource } from './operation'
import { done, doneAfter, resultOf } from './virtual-machine-view'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const agentShape = hostSchema.shape.agent.unwrap().shape
const sshShape = hostSchema.shape.ssh.unwrap().shape
const hostView = z.object({
  ...hostSchema.omit({ agent: true, openEnrolment: true, ssh: true }).shape,
  agent: z
    .object({ version: agentShape.version, address: agentShape.address, services: agentShape.services })
    .nullable()
    .describe('Null while no agent is connected.'),
  ssh: z.object({ address: sshShape.address, port: sshShape.port, username: sshShape.username }).nullable()
})
const maybe = z.number().nullable()
const hostDetails = hostView.extend({
  capacity: z
    .object({
      cpuCount: z.number(),
      cpuPercent: maybe,
      memoryUsedBytes: maybe,
      memoryTotalBytes: maybe,
      diskUsedBytes: maybe,
      diskTotalBytes: maybe
    })
    .nullable()
    .describe('What the host has and uses now. Null while it does not say.')
})
const enrolment = z
  .object(hostEnrolmentSchema.shape)
  .describe('How to start the agent on the host. The command works once and holds a secret, so show it only once.')

/** The host's details stay readable when it does not say what it uses. */
const readCapacity = async ({
  id,
  kind,
  state
}: VirtualMachineHost): Promise<z.input<typeof hostDetails>['capacity']> => {
  if (state.state !== 'connected') return null
  try {
    if (kind !== 'ssh') return (await readHostMetrics({ hostId: id }, { response: 'api' })).now
    const { cpuCount, memory } = await readHostResources(id)
    return {
      cpuCount,
      cpuPercent: null,
      memoryUsedBytes: (memory.totalKib - memory.freeKib - memory.buffersKib - memory.cachedKib) * 1024,
      memoryTotalBytes: memory.totalKib * 1024,
      diskUsedBytes: null,
      diskTotalBytes: null
    }
  } catch {
    return null
  }
}

const hosts = resource('hosts:read', 'hosts:write')

export const hostOperations = [
  hosts.get(
    '/hosts',
    'List hosts',
    {
      assistant: {
        rule: 'host.read',
        name: 'host.list',
        short: ['id', 'name', 'kind', 'enabled', 'state.state', 'state.reason.message', 'virtualMachines', 'docker']
      },
      description: 'The hosts that run virtual machines or Docker, with the state of their connection.',
      response: z.array(hostView)
    },
    () => readHosts()
  ),
  hosts.get(
    '/hosts/{hostId}',
    'Read a host and its capacity',
    {
      assistant: {
        rule: 'host.read',
        name: 'host.get',
        short: [
          'name',
          'kind',
          'enabled',
          'state.state',
          'state.reason.message',
          'virtualMachines',
          'docker',
          'remoteDesktops',
          'agent.version',
          'capacity'
        ]
      },
      response: hostDetails
    },
    async ({ params }) => {
      const host = await readHost(params.hostId)
      return { ...host, capacity: await readCapacity(host) }
    }
  ),
  hosts.post(
    '/hosts',
    'Add a host with an agent',
    {
      assistant: { rule: 'host.write', name: 'host.create', workflow: { not: 'answers-a-secret' }, secret: true },
      description:
        'Answers with the command that starts the agent, which somebody has to run on the host. Hosts over SSH are added in the console only.',
      body: z.strictObject(createAgentHostSchema.omit({ kind: true }).shape),
      response: z.object({ host: hostView, enrolment: enrolment.nullable() }),
      status: 201
    },
    (_, body) => resultOf(createHostAction({ kind: 'agent', ...body }))
  ),
  hosts.post(
    '/hosts/{hostId}/enrolment',
    'Create a new command for the agent of a host',
    {
      assistant: {
        rule: 'host.write',
        name: 'host.createEnrolment',
        workflow: { not: 'answers-a-secret' },
        secret: true
      },
      description:
        'The command before it stops working. The connection that the host has now stays until the new agent takes over.',
      body: z.strictObject(enrolHostSchema.shape),
      response: enrolment,
      status: 201
    },
    ({ params }, body) => resultOf(enrolHostAction({ hostId: params.hostId, ...body }))
  ),
  hosts.patch(
    '/hosts/{hostId}',
    'Rename, enable, disable or change a host',
    {
      assistant: { rule: 'host.write', name: 'host.update' },
      description:
        'Rebroid does not use a disabled host. Its virtual machines and containers keep running. The key of an SSH host changes only in the console.',
      body: z.strictObject(updateHostSchema.omit({ hostKeyFingerprint: true }).shape),
      response: hostView
    },
    ({ params }, body) => resultOf(updateHostAction({ hostId: params.hostId, ...body }))
  ),
  hosts.post(
    '/hosts/{hostId}/reconnect',
    'Connect to an SSH host again',
    {
      assistant: { rule: 'host.reconnect', name: 'host.reconnect' },
      description: 'For SSH hosts only. An agent connects by itself. The state in the answer says whether it worked.',
      response: hostView
    },
    ({ params }) => resultOf(reconnectHostAction(params.hostId))
  ),
  hosts.delete(
    '/hosts/{hostId}',
    'Remove a host from Rebroid',
    {
      assistant: { rule: 'host.remove', name: 'host.delete', losesData: true },
      description:
        'Its virtual machines and containers keep running there, but nobody can use them in Rebroid. The owners, names and notes of the machines are gone for good, also when the host is added again.',
      response: done
    },
    ({ params }) => doneAfter(removeHostAction(params.hostId))
  ),
  ...hostNetworkOperations,
  ...hostStorageOperations
]
