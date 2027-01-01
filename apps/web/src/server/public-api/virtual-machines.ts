import { machineMetricsSchema, metricRangeQuerySchema } from '@rebroid/core/contracts/metrics'
import { hostIdSchema } from '@rebroid/core/virtual-machines/common'
import { machineConsoleInfoSchema } from '@rebroid/core/virtual-machines/console'
import {
  createMachineSnapshotSchema,
  machineActionResponseSchema,
  machineDetailResponseSchema,
  machineSnapshotSchema,
  machineSummarySchema,
  machineXmlResponseSchema,
  setMachineAutostartSchema
} from '@rebroid/core/virtual-machines/machines'
import { machineAnnotationSchema, updateMachineMetadataSchema } from '@rebroid/core/virtual-machines/metadata'
import {
  machineGuestInfoSchema,
  machineHealthSchema,
  machineStatsResponseSchema
} from '@rebroid/core/virtual-machines/stats'
import { z } from 'zod'
import { loadApplicationActivity } from '@/server/audit/application-activity-query'
import { assertPermission, assertPlatformAdmin } from '@/server/auth/permission-errors'
import { parseRouteQuery } from '@/server/http/route-input'
import { requireFeature } from '@/server/orchestrator/features'
import {
  createVirtualMachineSnapshotAction,
  deleteVirtualMachineSnapshotAction,
  pauseVirtualMachineAction,
  rebootVirtualMachineAction,
  resetVirtualMachineAction,
  resumeVirtualMachineAction,
  revertVirtualMachineSnapshotAction,
  setVirtualMachineAutostartAction,
  shutdownVirtualMachineAction,
  startVirtualMachineAction,
  updateVirtualMachineDetailsAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { authorizeVirtualMachines } from '@/server/orchestrator/virtual-machines/caller'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { forceOffMachine } from '@/server/orchestrator/virtual-machines/force-off'
import {
  readMachine,
  readMachineGuestInfo,
  readMachineHealth,
  readMachineMetrics,
  readMachineSnapshots,
  readMachineStats,
  readMachineXml
} from '@/server/orchestrator/virtual-machines/reads'
import { auditActorLabel } from '@/shared/model/audit-event-presentation'
import { assertScopesBesides } from './assistant-rule'
import { coarserHistory, pointsQuery } from './coarser-history'
import { besidesMachineDetails } from './operation'
import { machineHardwareOperations } from './virtual-machine-hardware'
import { machineProvisioningOperations } from './virtual-machine-provisioning'
import {
  done,
  doneAfter,
  machineAfter,
  machineListItem,
  machinePath,
  machines,
  readDetails,
  machineView,
  refOf,
  resultOf,
  use,
  viewOf,
  type MachineListItem
} from './virtual-machine-view'
import type { AuditEvent } from '@/shared/contracts/audit'
import type { MachineActionResponse } from '@rebroid/core/virtual-machines/machines'

const paging = {
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
}

const listQuery = z.object({
  ...paging,
  owner: z.enum(['me', 'all']).default('me').describe('`all` is for administrators: the machines of everybody.'),
  search: z.string().trim().max(200).optional().describe('Part of a name or a tag.'),
  state: machineSummarySchema.shape.state.optional(),
  hostId: hostIdSchema.optional()
})

const byNameThenIdentity = (left: MachineListItem, right: MachineListItem) =>
  left.name.localeCompare(right.name) ||
  left.target.hostId.localeCompare(right.target.hostId) ||
  left.target.uuid.localeCompare(right.target.uuid)

const hardware = machineDetailResponseSchema.shape.machine.shape

const powerActions = {
  start: startVirtualMachineAction,
  shutdown: shutdownVirtualMachineAction,
  reboot: rebootVirtualMachineAction,
  pause: pauseVirtualMachineAction,
  resume: resumeVirtualMachineAction,
  reset: resetVirtualMachineAction
}
const powerAnswer = machineView.meta({ description: machineActionResponseSchema.shape.machine.description })

const afterPower = ({ host, machine }: MachineActionResponse) => viewOf(machine, host)

const metricsQuery = z.object({ ...metricRangeQuerySchema.shape, points: pointsQuery })

const activityQuery = z.object({
  ...paging,
  search: z.string().trim().max(200).optional(),
  outcome: z.enum(['success', 'failure']).optional()
})
const activityItem = z.object({
  id: z.number(),
  at: z.string().meta({ format: 'date-time' }),
  action: z.string(),
  actor: z.string(),
  outcome: z.enum(['success', 'failure']),
  details: z.object({
    failure: z.string().optional(),
    appliesAt: z.string().optional(),
    enabled: z.boolean().optional(),
    workflowName: z.string().optional(),
    workflowRunId: z.string().optional()
  })
})
const activityOf = (event: AuditEvent) => ({
  id: event.id,
  at: event.createdAt,
  action: event.action,
  actor: auditActorLabel(event),
  outcome: event.outcome,
  details: event.details
})

const snapshot = z.object(machineSnapshotSchema.shape)

export const virtualMachineOperations = [
  machines.get(
    '/virtual-machines',
    'List your virtual machines',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.list',
        short: ['name', 'state', 'target.hostId', 'target.uuid', 'hostName', 'stale', 'restartNeeded']
      },
      description:
        'Those that the account owns, which are the ones it can run workflows on. Machines of a host that Rebroid has not read since it started are missing.',
      scopeNote: `With \`owner=all\` also ${besidesMachineDetails.map(scope => `\`${scope}\``).join(' or ')}.`,
      query: listQuery,
      response: z.object({
        items: z.array(machineListItem),
        total: z.number(),
        page: z.number(),
        pageSize: z.number()
      })
    },
    async ({ actor, url }) => {
      const { page, pageSize, owner, search, state, hostId } = parseRouteQuery(
        url,
        listQuery,
        'Invalid virtual machine filter or pagination.'
      )
      await requireFeature('feature.virtual-machines', 'api')
      assertPermission(
        actor.permissions,
        'virtual-machines:view',
        'You do not have permission to view virtual machines.'
      )
      if (owner === 'all') {
        assertPlatformAdmin(actor)
        assertScopesBesides(actor.scopes, { besides: besidesMachineDetails })
      }
      // An administrator has to ask for the others: a workflow runs only on a machine that its own account owns.
      const answer = await orchestratorVirtualMachinesClient.listMachines({
        userId: actor.ownerUserId,
        scope: owner === 'all' ? 'all' : 'owner'
      })
      const hostById = new Map(answer.hosts.map(host => [host.hostId, host]))
      const wanted = search?.toLowerCase()
      const items = answer.machines
        .filter(machine => (!state || machine.state === state) && (!hostId || machine.hostId === hostId))
        .map(machine => viewOf(machine, hostById.get(machine.hostId)))
        .filter(
          ({ name, libvirtName, tags }) =>
            !wanted || [name, libvirtName, ...tags].some(text => text.toLowerCase().includes(wanted))
        )
        .toSorted(byNameThenIdentity)
      const start = (page - 1) * pageSize
      return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize }
    }
  ),
  ...machineProvisioningOperations,
  readDetails(
    machinePath,
    'Read a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.get',
        short: [
          'name',
          'state',
          'stateReason',
          'stale',
          'restartNeeded',
          'vcpus',
          'memoryBytes',
          'autostart',
          'tags',
          'console.vnc.state',
          'console.vnc.reason'
        ]
      },
      description:
        'Disks, network cards and displays need the permission to view technical details. Administrators can read every machine.',
      response: machineView.extend({
        disks: hardware.disks.optional(),
        interfaces: hardware.interfaces.optional(),
        graphics: hardware.graphics.optional(),
        console: z.object(machineConsoleInfoSchema.shape)
      })
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      const { host, machine, console } = await readMachine(hostId, uuid)
      return { ...viewOf(machine, host), console }
    }
  ),
  machines.patch(
    machinePath,
    'Change the name, icon, tags or note of a virtual machine',
    {
      assistant: { rule: 'vm.setUp', name: 'vm.updateDetails', permissions: ['virtual-machines:edit-details'] },
      description: 'Only what Rebroid stores changes. The machine keeps its name in libvirt.',
      body: z.strictObject(updateMachineMetadataSchema.shape),
      response: z.object(machineAnnotationSchema.shape)
    },
    async (ctx, details) => resultOf(updateVirtualMachineDetailsAction({ ...refOf(ctx), details }))
  ),
  use.post(
    `${machinePath}/power`,
    'Start, stop, pause or restart a virtual machine',
    {
      assistant: [
        { rule: 'vm.start', name: 'vm.start', workflow: { twin: 'machine.start' }, when: { action: 'start' } },
        {
          rule: 'vm.stop',
          name: 'vm.shutDown',
          workflow: { twin: 'machine.shutdown' },
          permissions: ['virtual-machines:stop'],
          when: { action: 'shutdown' },
          description: 'Asks the guest to shut down. It usually still runs when the answer comes; read it again.'
        },
        {
          rule: 'vm.stop',
          name: 'vm.reboot',
          workflow: { twin: 'machine.restart' },
          permissions: ['virtual-machines:restart'],
          when: { action: 'reboot' },
          description: 'Asks the guest to restart.'
        },
        {
          rule: 'vm.stop',
          name: 'vm.pause',
          workflow: { twin: 'machine.pause' },
          permissions: ['virtual-machines:stop'],
          when: { action: 'pause' }
        },
        { rule: 'vm.start', name: 'vm.resume', workflow: { twin: 'machine.resume' }, when: { action: 'resume' } },
        {
          rule: 'vm.forceOff',
          name: 'vm.forceOff',
          workflow: { twin: 'machine.forceOff' },
          permissions: ['virtual-machines:stop'],
          losesData: true,
          when: { action: 'force-off' },
          description: 'As pulling the plug: the guest loses what it did not write to its disk.'
        },
        {
          rule: 'vm.forceOff',
          name: 'vm.reset',
          workflow: { twin: 'machine.reset' },
          permissions: ['virtual-machines:restart'],
          losesData: true,
          when: { action: 'reset' },
          description: 'As the reset button: the guest loses what it did not write to its disk.'
        }
      ],
      description:
        '`start` and `resume` count against the limit of open machines. `force-off` and `reset` lose what the guest did not write to its disk',
      body: z.strictObject({
        action: z.enum(['start', 'shutdown', 'reboot', 'pause', 'resume', 'force-off', 'reset'])
      }),
      response: powerAnswer
    },
    async (ctx, { action }) => {
      const ref = refOf(ctx)
      if (action === 'force-off') return afterPower(await forceOffMachine(ref.hostId, ref.uuid))
      return machineAfter(powerActions[action](ref))
    }
  ),
  machines.post(
    `${machinePath}/autostart`,
    'Choose whether a virtual machine starts with its host',
    {
      assistant: { rule: 'vm.setUp', name: 'vm.setAutostart', permissions: ['virtual-machines:change-autostart'] },
      body: z.strictObject(setMachineAutostartSchema.shape),
      response: machineView
    },
    async (ctx, { enabled }) => machineAfter(setVirtualMachineAutostartAction({ ...refOf(ctx), enabled }))
  ),
  readDetails(
    `${machinePath}/snapshots`,
    'List the snapshots of a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.listSnapshots',
        short: ['name', 'description', 'createdAtMs', 'current']
      },
      response: z.array(snapshot)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineSnapshots(hostId, uuid)
    }
  ),
  use.post(
    `${machinePath}/snapshots`,
    'Take a snapshot of a virtual machine',
    {
      assistant: {
        rule: 'vm.snapshot',
        name: 'vm.createSnapshot',
        workflow: { done: 'at-once', creates: null, twin: 'machine.createSnapshot' }
      },
      description: 'It has the disks, and the memory as well while the machine runs.',
      body: z.strictObject({
        name: createMachineSnapshotSchema.shape.name.describe('Letters, digits, dots, dashes and underscores.'),
        description: createMachineSnapshotSchema.shape.description
      }),
      response: snapshot,
      status: 201
    },
    async (ctx, body) => resultOf(createVirtualMachineSnapshotAction({ ...refOf(ctx), snapshot: body }))
  ),
  use.post(
    `${machinePath}/snapshots/{name}/revert`,
    'Return a virtual machine to a snapshot',
    {
      assistant: {
        rule: 'vm.revert',
        name: 'vm.revertSnapshot',
        workflow: { twin: 'machine.revertSnapshot' },
        losesData: true
      },
      description: 'Everything on its disks since the snapshot is lost, and its hardware settings come back too.',
      response: machineView
    },
    async ctx => machineAfter(revertVirtualMachineSnapshotAction({ ...refOf(ctx), name: ctx.params.name }))
  ),
  use.delete(
    `${machinePath}/snapshots/{name}`,
    'Delete a snapshot of a virtual machine',
    {
      assistant: {
        rule: 'vm.revert',
        name: 'vm.deleteSnapshot',
        workflow: { twin: 'machine.deleteSnapshot' },
        losesData: true
      },
      description: 'The machine stays as it is, and so do the snapshots taken later.',
      response: done
    },
    async ctx => doneAfter(deleteVirtualMachineSnapshotAction({ ...refOf(ctx), name: ctx.params.name }))
  ),
  readDetails(
    `${machinePath}/guest`,
    'Read the addresses, operating system and file systems of the guest',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getGuest',
        short: [
          'running',
          'agent',
          'hostname',
          'os.name',
          'os.version',
          'addresses.interfaces.addresses.address',
          'filesystems.mountpoint',
          'filesystems.usedBytes',
          'filesystems.totalBytes'
        ]
      },
      description:
        'Most of it comes from the guest agent and is missing without one. Addresses can also come from the host.',
      response: z.object(machineGuestInfoSchema.shape)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineGuestInfo(hostId, uuid)
    }
  ),
  machines.get(
    `${machinePath}/health`,
    'Read the disk usage, memory and warnings of a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getHealth',
        short: [
          'running',
          'pendingChanges',
          'messages.text',
          'disks.target',
          'disks.error',
          'disks.allocationBytes',
          'disks.capacityBytes',
          'memory.usableBytes',
          'memory.actualBytes'
        ]
      },
      response: z.object(machineHealthSchema.shape)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineHealth(hostId, uuid)
    }
  ),
  machines.get(
    `${machinePath}/stats`,
    'Read the current counters of a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getStats',
        short: [
          'stats.sampledAtMs',
          'stats.vcpus',
          'stats.cpuTimeNs',
          'stats.memory.usedBytes',
          'stats.memory.availableBytes',
          'stats.disks.target',
          'stats.disks.readBytes',
          'stats.disks.writeBytes',
          'stats.interfaces.target',
          'stats.interfaces.receivedBytes',
          'stats.interfaces.sentBytes'
        ]
      },
      description: 'Most of them only ever grow: compare two reads to get a rate.',
      response: z.object({ stats: machineStatsResponseSchema.shape.stats })
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineStats(hostId, uuid)
    }
  ),
  machines.get(
    `${machinePath}/metrics`,
    'Read what a virtual machine used before',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getMetrics',
        short: ['state', 'from', 'bucketSeconds', 'history.cpuPercent', 'history.memoryBytes']
      },
      description: 'CPU, memory, network and disk use over time, one list per value.',
      query: metricsQuery,
      response: z.object(machineMetricsSchema.shape)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      const { points, ...query } = parseRouteQuery(ctx.url, metricsQuery, 'Invalid range or number of points.')
      return coarserHistory(await readMachineMetrics(hostId, uuid, query, ctx.request.signal), points)
    }
  ),
  readDetails(
    `${machinePath}/xml`,
    'Read the domain XML of a virtual machine',
    {
      assistant: { rule: 'vm.read', name: 'vm.getXml', workflow: { rare: true }, short: ['xml'] },
      response: z.object({ xml: machineXmlResponseSchema.shape.xml })
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineXml(hostId, uuid)
    }
  ),
  readDetails(
    `${machinePath}/activity`,
    'Read what happened to a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.listActivity',
        short: ['at', 'action', 'actor', 'outcome', 'details.failure'],
        administrator: true
      },
      description:
        'For administrators. Newest first: who changed the machine, also outside Rebroid, and what went wrong.',
      query: activityQuery,
      response: z.object({
        items: z.array(activityItem),
        total: z.number(),
        page: z.number(),
        pageSize: z.number()
      })
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      const query = parseRouteQuery(ctx.url, activityQuery, 'Invalid activity filter or pagination.')
      await authorizeVirtualMachines('admin')
      const { result } = await loadApplicationActivity(
        `${hostId}/${uuid}`,
        { ...query, page: String(query.page), pageSize: String(query.pageSize) },
        'virtual_machine'
      )
      const { events, total, page, pageSize } = result
      return { items: events.map(activityOf), total, page, pageSize }
    }
  ),
  ...machineHardwareOperations
]
