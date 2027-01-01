import {
  consoleSettingsSchema,
  consoleSetupResponseSchema,
  updateConsoleSettingsSchema
} from '@rebroid/core/virtual-machines/console'
import {
  discardPendingDefinitionSchema,
  machineDefinitionPreviewSchema,
  machineDefinitionSchema,
  machineDefinitionUpdateResponseSchema,
  machineHostDeviceListSchema,
  updateMachineDefinitionSchema
} from '@rebroid/core/virtual-machines/definition'
import {
  guestToolsChangeSchema,
  insertGuestToolsSchema,
  machineGuestToolsSchema
} from '@rebroid/core/virtual-machines/guest-tools'
import { machineCompatibilitySchema, machinePendingChangesSchema } from '@rebroid/core/virtual-machines/stats'
import {
  beginBackupSchema,
  blockJobResponseSchema,
  blockJobSpeedSchema,
  createCheckpointSchema,
  filesystemCountSchema,
  machineCheckpointSchema,
  machineStorageSchema,
  resizeDiskSchema,
  startBlockJobSchema
} from '@rebroid/core/virtual-machines/storage'
import {
  machineTuningSchema,
  machineTuningUpdateResponseSchema,
  updateMachineTuningSchema
} from '@rebroid/core/virtual-machines/tuning'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import {
  discardVirtualMachinePendingChangesAction,
  setUpVirtualMachineConsoleAction,
  setVirtualMachineKeyboardLayoutAction,
  takeVirtualMachineClipboardAction,
  updateVirtualMachineDefinitionAction
} from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import {
  abortVirtualMachineJobAction,
  beginVirtualMachineBackupAction,
  createVirtualMachineCheckpointAction,
  deleteVirtualMachineCheckpointAction,
  endVirtualMachineBlockJobAction,
  resizeVirtualMachineDiskAction,
  setVirtualMachineBlockJobSpeedAction,
  setVirtualMachineFilesystemsFrozenAction,
  startVirtualMachineBlockJobAction,
  updateVirtualMachineTuningAction
} from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import {
  ejectMachineGuestTools,
  insertMachineGuestTools,
  readMachineGuestTools
} from '@/server/orchestrator/virtual-machines/guest-tools'
import {
  previewMachineDefinition,
  readMachineCompatibility,
  readMachineDefinition,
  readMachineHostDevices,
  readMachinePendingChanges,
  readMachineStorage,
  readMachineTuning
} from '@/server/orchestrator/virtual-machines/reads'
import { hasText, searchFilter } from './list-page'
import { machineBackup } from './steps/follows'
import { done, doneAfter, machinePath, machines, readDetails, refOf, resultOf } from './virtual-machine-view'

const hardwarePath = `${machinePath}/hardware`
const diskPath = `${machinePath}/disks/{disk}`

const definition = machineDefinitionSchema.shape
const hardwareChanged = z.object({
  revision: definition.revision,
  resources: definition.resources,
  appliesAt: machineDefinitionUpdateResponseSchema.shape.appliesAt
})
const change = updateMachineDefinitionSchema.shape
const hardwareChange = z.strictObject({
  ...change,
  domainXml: change.domainXml.describe('For administrators: the whole domain XML instead of single changes.'),
  tuning: change.tuning.describe('For administrators: XML fragments of the machine by name, as read.')
})

const deviceKind = definition.devices.element.shape.kind
const hardwareQuery = z.object({
  kind: deviceKind.optional().describe('Only the devices of this kind.')
})
const hostDevice = machineHostDeviceListSchema.element.shape
const hostDevicesQuery = z.object({
  type: hostDevice.type.optional(),
  search: searchFilter('Part of the name or the address.')
})

/** Hardware, disks and the console of a machine. What only administrators can do says so and is refused for others. */
export const machineHardwareOperations = [
  readDetails(
    hardwarePath,
    'Read the hardware of a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getHardware',
        short: [
          'revision',
          'running',
          'resources.vcpus',
          'resources.memoryMiB',
          'devices.id',
          'devices.kind',
          'devices.summary'
        ]
      },
      description:
        'The stored settings that the next start uses, with the `revision` that a change has to name. Owners see disks, network cards and displays only.',
      query: hardwareQuery,
      response: z.object(definition)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      const { kind } = parseRouteQuery(ctx.url, hardwareQuery, 'Unknown kind of device.')
      const read = await readMachineDefinition(hostId, uuid)
      return { ...read, devices: read.devices.filter(device => !kind || device.kind === kind) }
    }
  ),
  readDetails(
    `${hardwarePath}/options`,
    'Read which hardware the host supports for a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getHardwareOptions',
        workflow: { not: 'helps-writing' },
        short: [
          'maxVcpus',
          'target.machine',
          'firmware',
          'secureBoot',
          'cpuModes.name',
          'cpuModes.supported',
          'checks.subject',
          'checks.value',
          'checks.status'
        ]
      },
      response: z.object(machineCompatibilitySchema.shape)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineCompatibility(hostId, uuid)
    }
  ),
  readDetails(
    `${hardwarePath}/host-devices`,
    'List the devices of the host that a virtual machine can get',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.listHostDevices',
        short: ['name', 'type', 'source'],
        administrator: true
      },
      description: 'For administrators: its PCI, USB and mediated devices.',
      query: hostDevicesQuery,
      response: machineHostDeviceListSchema
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      const { type, search } = parseRouteQuery(ctx.url, hostDevicesQuery, 'Invalid device filter.')
      return (await readMachineHostDevices(hostId, uuid)).filter(
        device => (!type || device.type === type) && hasText(search, device.name, device.source)
      )
    }
  ),
  machines.patch(
    hardwarePath,
    'Change the CPU, memory or devices of a virtual machine',
    {
      assistant: { rule: 'vm.update', name: 'vm.updateHardware', losesData: true },
      description:
        'Changes all of it or nothing. A running machine gets it when it is next shut down and started. To change or empty a CD drive, update its disk. Removing a disk keeps its volume. Owners can change CPU and memory, the bus of a disk, the model of a network card and the type of a display, and remove those devices. The rest is for administrators.',
      body: hardwareChange,
      response: hardwareChanged
    },
    async (ctx, body) => resultOf(updateVirtualMachineDefinitionAction({ ...refOf(ctx), change: body }))
  ),
  machines.post(
    `${hardwarePath}/preview`,
    'Read the domain XML that a hardware change would make',
    {
      assistant: {
        rule: 'vm.update',
        name: 'vm.previewHardware',
        workflow: { not: 'helps-writing' },
        administrator: true
      },
      description: 'For administrators. Nothing changes.',
      body: hardwareChange,
      response: z.object({ xml: machineDefinitionPreviewSchema.shape.xml })
    },
    async (ctx, body) => {
      const { hostId, uuid } = refOf(ctx)
      return previewMachineDefinition(hostId, uuid, body)
    }
  ),
  readDetails(
    `${hardwarePath}/pending`,
    'List the hardware changes that wait for the next start',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.listPendingHardware',
        short: ['running', 'changes.change', 'changes.kind', 'changes.area', 'changes.summary', 'changes.fields']
      },
      response: z.object(machinePendingChangesSchema.omit({ xml: true }).shape)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachinePendingChanges(hostId, uuid)
    }
  ),
  machines.post(
    `${hardwarePath}/pending/discard`,
    'Discard the hardware changes that wait for the next start',
    {
      assistant: { rule: 'vm.update', name: 'vm.discardPendingHardware', losesData: true },
      body: z.strictObject(discardPendingDefinitionSchema.shape),
      response: hardwareChanged
    },
    async (ctx, body) => resultOf(discardVirtualMachinePendingChangesAction({ ...refOf(ctx), ...body }))
  ),
  machines.post(
    `${machinePath}/console/setup`,
    'Set up the console or the clipboard of a virtual machine',
    {
      assistant: [
        {
          rule: 'vm.setUp',
          name: 'vm.setUpConsole',
          permissions: ['virtual-machines:configure-console'],
          when: { part: 'console' },
          description: 'Gives the machine the display that Rebroid and its workflows use.'
        },
        {
          rule: 'vm.setUp',
          name: 'vm.setUpClipboard',
          permissions: ['virtual-machines:configure-console'],
          when: { part: 'clipboard' },
          description: 'Takes the clipboard from SPICE, if that has it.'
        }
      ],
      description: 'Changes the stored settings. A running machine has to be shut down and started for it',
      body: z.strictObject({ part: z.enum(['console', 'clipboard']) }),
      response: z.object(consoleSetupResponseSchema.shape)
    },
    async (ctx, { part }) =>
      resultOf(
        part === 'console'
          ? setUpVirtualMachineConsoleAction(refOf(ctx))
          : takeVirtualMachineClipboardAction(refOf(ctx))
      )
  ),
  machines.patch(
    `${machinePath}/console`,
    'Set the keyboard layout that workflows type with',
    {
      assistant: {
        rule: 'vm.setUp',
        name: 'vm.setKeyboardLayout',
        permissions: ['virtual-machines:configure-console']
      },
      description: 'It has to be the one that the guest uses.',
      body: z.strictObject(updateConsoleSettingsSchema.shape),
      response: z.object(consoleSettingsSchema.shape)
    },
    async (ctx, body) => resultOf(setVirtualMachineKeyboardLayoutAction({ ...refOf(ctx), ...body }))
  ),
  readDetails(
    `${machinePath}/guest-tools`,
    'List the guest tools that can be inserted into a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.listGuestTools',
        workflow: { lists: { tools: 'guest-tools' } },
        short: ['tools.id', 'tools.name', 'inserted', 'replacesDisc']
      },
      response: z.object(machineGuestToolsSchema.shape)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineGuestTools(hostId, uuid)
    }
  ),
  machines.post(
    `${machinePath}/guest-tools`,
    'Insert the disc of guest tools into a virtual machine',
    {
      assistant: {
        rule: 'vm.setUp',
        name: 'vm.insertGuestTools',
        workflow: { fields: { id: 'guest-tools' } },
        permissions: ['virtual-machines:view']
      },
      description: 'A person runs them in the guest.',
      body: z.strictObject(insertGuestToolsSchema.shape),
      response: z.object(guestToolsChangeSchema.shape)
    },
    async (ctx, body) => {
      const { hostId, uuid } = refOf(ctx)
      return insertMachineGuestTools(hostId, uuid, body)
    }
  ),
  machines.delete(
    `${machinePath}/guest-tools`,
    'Eject the disc of guest tools from a virtual machine',
    {
      assistant: { rule: 'vm.setUp', name: 'vm.ejectGuestTools', permissions: ['virtual-machines:view'] },
      response: z.object(guestToolsChangeSchema.shape)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return ejectMachineGuestTools(hostId, uuid)
    }
  ),
  readDetails(
    `${machinePath}/tuning`,
    'Read the CPU pinning, limits and other tuning of a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getTuning',
        short: ['running', 'host.cpuCount', 'vcpus', 'vcpuPins', 'memoryLimits', 'balloon', 'numa'],
        administrator: true
      },
      description: 'For administrators. `live` is how it runs, `config` how it starts next time.',
      response: z.object(machineTuningSchema.shape)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineTuning(hostId, uuid)
    }
  ),
  machines.patch(
    `${machinePath}/tuning`,
    'Change the CPU pinning, limits and other tuning of a virtual machine',
    {
      assistant: {
        rule: 'vm.update',
        name: 'vm.updateTuning',
        workflow: { rare: true },
        administrator: true,
        losesData: true
      },
      description: 'For administrators. Taking memory or CPUs from a running machine can end programs in the guest.',
      body: z.strictObject(updateMachineTuningSchema.shape),
      response: z.object({ applied: machineTuningUpdateResponseSchema.shape.applied })
    },
    async (ctx, body) => resultOf(updateVirtualMachineTuningAction({ ...refOf(ctx), change: body }))
  ),
  readDetails(
    `${machinePath}/storage`,
    'Read the disk images, checkpoints and running jobs of a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getStorage',
        short: [
          'disks.target',
          'disks.format',
          'disks.capacityBytes',
          'disks.allocationBytes',
          'disks.chainRevision',
          'disks.backingChain.index',
          'disks.job',
          'checkpoints.name',
          'job.operation',
          'job.dataProcessedBytes',
          'job.dataTotalBytes',
          'backup.mode'
        ],
        administrator: true
      },
      description: 'For administrators.',
      response: z.object(machineStorageSchema.shape)
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineStorage(hostId, uuid)
    }
  ),
  machines.post(
    `${diskPath}/resize`,
    'Enlarge a disk of a running virtual machine',
    {
      assistant: { rule: 'vm.update', name: 'vm.resizeDisk', administrator: true, losesData: true },
      description:
        'For administrators. It cannot be made smaller again. The guest still has to enlarge its partition and file system. `disk` is its target, such as `vda`.',
      body: z.strictObject(resizeDiskSchema.shape),
      response: done
    },
    async (ctx, { bytes }) => doneAfter(resizeVirtualMachineDiskAction({ ...refOf(ctx), disk: ctx.params.disk, bytes }))
  ),
  machines.post(
    `${diskPath}/job`,
    'Merge or copy the images of a disk of a running virtual machine',
    {
      assistant: {
        rule: 'vm.update',
        name: 'vm.startDiskJob',
        workflow: { rare: true },
        administrator: true,
        losesData: true
      },
      description:
        'For administrators. A commit writes into an older image, and a copy with `reuseExternal` overwrites a file of the host. Read the storage of the machine first.',
      body: z.strictObject(startBlockJobSchema.shape),
      response: z.object(blockJobResponseSchema.shape)
    },
    async (ctx, job) => resultOf(startVirtualMachineBlockJobAction({ ...refOf(ctx), disk: ctx.params.disk, job }))
  ),
  machines.patch(
    `${diskPath}/job`,
    'Change the speed limit of a disk job',
    {
      assistant: { rule: 'vm.update', name: 'vm.setDiskJobSpeed', workflow: { rare: true }, administrator: true },
      description: 'For administrators.',
      body: z.strictObject(blockJobSpeedSchema.shape),
      response: done
    },
    async (ctx, body) =>
      doneAfter(setVirtualMachineBlockJobSpeedAction({ ...refOf(ctx), disk: ctx.params.disk, ...body }))
  ),
  machines.delete(
    `${diskPath}/job`,
    'End a disk job',
    {
      assistant: { rule: 'vm.update', name: 'vm.endDiskJob', workflow: { rare: true }, administrator: true },
      description: 'For administrators.',
      body: z.strictObject({
        pivot: z
          .boolean()
          .describe('True moves the machine to the new image of a job that is `ready`. False cancels the job.')
      }),
      response: done
    },
    async (ctx, { pivot }) =>
      doneAfter(endVirtualMachineBlockJobAction({ ...refOf(ctx), disk: ctx.params.disk, pivot }))
  ),
  machines.post(
    `${machinePath}/checkpoints`,
    'Create a checkpoint for incremental backups',
    {
      assistant: {
        rule: 'vm.update',
        name: 'vm.createCheckpoint',
        workflow: { done: 'at-once', creates: null, rare: true },
        administrator: true
      },
      description: 'For administrators. It marks a point in time and holds no data; a snapshot does.',
      body: z.strictObject(createCheckpointSchema.shape),
      response: z.object(machineCheckpointSchema.shape),
      status: 201
    },
    async (ctx, request) => resultOf(createVirtualMachineCheckpointAction({ ...refOf(ctx), request }))
  ),
  machines.delete(
    `${machinePath}/checkpoints/{name}`,
    'Delete a checkpoint',
    {
      assistant: {
        rule: 'vm.update',
        name: 'vm.deleteCheckpoint',
        workflow: { rare: true },
        administrator: true,
        losesData: true
      },
      description: 'For administrators. No incremental backup can start from it any more.',
      body: z.strictObject({
        children: z
          .enum(['none', 'children', 'children-only'])
          .describe('`children` also deletes the later ones, `children-only` deletes those and keeps this one.')
      }),
      response: done
    },
    async (ctx, { children }) =>
      doneAfter(deleteVirtualMachineCheckpointAction({ ...refOf(ctx), name: ctx.params.name, children }))
  ),
  machines.post(
    `${machinePath}/backup`,
    'Back up disks of a running virtual machine to a directory of its host',
    {
      assistant: {
        rule: 'vm.update',
        name: 'vm.startBackup',
        workflow: { done: machineBackup, rare: true },
        administrator: true
      },
      description: 'For administrators. It goes on after the answer; the storage of the machine says how far it is.',
      body: z.strictObject(beginBackupSchema.shape),
      response: done,
      status: 202
    },
    async (ctx, request) => doneAfter(beginVirtualMachineBackupAction({ ...refOf(ctx), request }))
  ),
  machines.delete(
    `${machinePath}/job`,
    'Cancel the running job of a virtual machine, such as a backup',
    {
      assistant: { rule: 'vm.update', name: 'vm.cancelJob', workflow: { rare: true }, administrator: true },
      description: 'For administrators.',
      response: done
    },
    async ctx => doneAfter(abortVirtualMachineJobAction(refOf(ctx)))
  ),
  machines.post(
    `${machinePath}/filesystems`,
    'Freeze or thaw the file systems of the guest',
    {
      assistant: [
        {
          rule: 'vm.update',
          name: 'vm.freezeFilesystems',
          workflow: { rare: true },
          administrator: true,
          when: { frozen: true },
          description: 'The guest cannot write until you thaw them.'
        },
        {
          rule: 'vm.update',
          name: 'vm.thawFilesystems',
          workflow: { rare: true },
          administrator: true,
          when: { frozen: false }
        }
      ],
      description: 'For administrators. It needs the guest agent',
      body: z.strictObject({ frozen: z.boolean() }),
      response: z.object(filesystemCountSchema.shape)
    },
    async (ctx, { frozen }) => resultOf(setVirtualMachineFilesystemsFrozenAction({ ...refOf(ctx), frozen }))
  )
]
