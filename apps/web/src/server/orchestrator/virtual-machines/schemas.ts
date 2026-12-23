import { hostReadStatusSchema, inventoryWarningSchema } from '@rebroid/core/virtual-machines/common'
import { deviceKinds } from '@rebroid/core/virtual-machines/limits'
import { z } from 'zod'
import { contractObject } from '../response-schema'
import type {
  VirtualMachineDefinition,
  VirtualMachineDefinitionUpdate,
  VirtualMachineStoragePoolActionResponse,
  VirtualMachineStoragePoolList,
  VirtualMachineVolumeList
} from '@/shared/contracts/virtual-machines'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

type Schemas = OrchestratorApiSchemas

const definitionFieldsSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))

const definitionDeviceSchema = z.object({
  id: z.string(),
  kind: z.enum(deviceKinds),
  summary: z.string(),
  fields: definitionFieldsSchema,
  xml: z.string()
})

const definitionShape = {
  tuning: z.record(z.string(), z.string()).optional(),
  revision: z.string(),
  resources: z.object({ vcpus: z.number().nullable(), memoryMiB: z.number().nullable() }),
  devices: z.array(definitionDeviceSchema),
  persistent: z.boolean(),
  running: z.boolean()
}

export const machineHostDevicesSchema = z.array(
  contractObject<Schemas['MachineHostDeviceDto']>()({
    name: z.string(),
    type: z.enum(['usb', 'pci', 'mdev']),
    source: z.string()
  })
)

export const machineDefinitionSchema = contractObject<VirtualMachineDefinition>()(definitionShape)

export const machineDefinitionPreviewSchema = z.object({ xml: z.string(), definition: machineDefinitionSchema })

export const machineDefinitionUpdateSchema = contractObject<VirtualMachineDefinitionUpdate>()({
  ...definitionShape,
  appliesAt: z.enum(['next-start', 'already'])
})

export const storagePoolSchema = contractObject<Schemas['StoragePoolDto']>()({
  hostId: z.string(),
  uuid: z.string(),
  name: z.string(),
  state: z.enum(['inactive', 'building', 'running', 'degraded', 'inaccessible']),
  autostart: z.boolean(),
  capacityBytes: z.number(),
  allocationBytes: z.number(),
  availableBytes: z.number(),
  type: z
    .enum([
      'dir',
      'fs',
      'netfs',
      'logical',
      'disk',
      'iscsi',
      'iscsi-direct',
      'scsi',
      'mpath',
      'rbd',
      'gluster',
      'zfs',
      'vstorage',
      'other'
    ])
    .nullable(),
  path: z.string().nullable(),
  warning: inventoryWarningSchema.optional()
})

export const storagePoolListSchema = contractObject<VirtualMachineStoragePoolList>()({
  host: hostReadStatusSchema,
  pools: z.array(storagePoolSchema)
})

export const storagePoolActionResponseSchema = contractObject<VirtualMachineStoragePoolActionResponse>()({
  host: hostReadStatusSchema,
  pool: storagePoolSchema
})

export const volumeSchema = contractObject<Schemas['VolumeDto']>()({
  hostId: z.string(),
  poolUuid: z.string(),
  name: z.string(),
  format: z.string().nullable(),
  capacityBytes: z.number().nullable(),
  allocationBytes: z.number().nullable(),
  warning: inventoryWarningSchema.optional()
})

export const volumeListSchema = contractObject<VirtualMachineVolumeList>()({
  host: hostReadStatusSchema,
  poolUuid: z.string(),
  volumes: z.array(volumeSchema),
  refreshedAt: z.string().nullable()
})
