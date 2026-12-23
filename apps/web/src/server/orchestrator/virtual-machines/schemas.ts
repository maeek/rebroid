import { deviceKinds } from '@rebroid/core/virtual-machines/limits'
import { z } from 'zod'
import { contractObject } from '../response-schema'
import type { VirtualMachineDefinition, VirtualMachineDefinitionUpdate } from '@/shared/contracts/virtual-machines'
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
