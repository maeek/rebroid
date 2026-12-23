import { virtualMachineTargetSchema } from '@rebroid/core/automation/targets'
import { machineSummarySchema } from '@rebroid/core/virtual-machines/machines'
import { z } from 'zod'
import { assertPermission } from '@/server/auth/permission-errors'
import { parseRouteQuery } from '@/server/http/route-input'
import { requireFeature } from '@/server/orchestrator/features'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { scopedMethod } from './operation'

const pageQuery = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
})

const virtualMachine = z.strictObject({
  target: virtualMachineTargetSchema.meta({
    description: 'Names the machine in a run, a schedule, a webhook listener or a shortcut.'
  }),
  name: z.string(),
  state: machineSummarySchema.shape.state,
  hostName: z.string(),
  stale: z.boolean().meta({ description: 'The state is the last known one, because the host is not connected now.' })
})

type VirtualMachine = z.output<typeof virtualMachine>

const byNameThenIdentity = (left: VirtualMachine, right: VirtualMachine) =>
  left.name.localeCompare(right.name) ||
  left.target.hostId.localeCompare(right.target.hostId) ||
  left.target.uuid.localeCompare(right.target.uuid)

const virtualMachinesRead = scopedMethod('GET', 'virtual-machines:read')

export const virtualMachineOperations = [
  virtualMachinesRead(
    '/virtual-machines',
    'List your virtual machines',
    {
      description:
        'Lists the machines that the account owns, which are those it can run workflows on. Machines of a host that Rebroid has not read since it started are missing.',
      query: pageQuery,
      response: z.strictObject({
        items: z.array(virtualMachine),
        total: z.number(),
        page: z.number(),
        pageSize: z.number()
      })
    },
    async ({ actor, url }) => {
      const { page, pageSize } = parseRouteQuery(url, pageQuery, 'Invalid virtual machine pagination.')
      await requireFeature('feature.virtual-machines', 'api')
      assertPermission(
        actor.permissions,
        'virtual-machines:view',
        'You do not have permission to view virtual machines.'
      )
      // Also for an administrator: a workflow runs only on a machine that its own account owns.
      const { hosts, machines } = await orchestratorVirtualMachinesClient.listMachines({
        userId: actor.ownerUserId,
        scope: 'owner'
      })
      const hostById = new Map(hosts.map(host => [host.hostId, host]))
      const items = machines
        .map((machine): VirtualMachine => {
          const { hostId, uuid, state } = machine
          const host = hostById.get(hostId)
          return {
            target: { kind: 'virtual-machine', hostId, uuid: uuid.toLowerCase() },
            name: virtualMachineName(machine),
            state,
            hostName: host?.name ?? hostId,
            stale: host?.stale ?? true
          }
        })
        .toSorted(byNameThenIdentity)
      const start = (page - 1) * pageSize
      return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize }
    }
  )
]
