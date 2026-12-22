import { hostReadStatusSchema } from '@rebroid/core/virtual-machines/common'
import { networkSchema } from '@rebroid/core/virtual-machines/networks'
import { z } from 'zod'
import { contractObject } from '../response-schema'
import { storagePoolSchema, volumeSchema } from './schemas'
import type {
  VirtualMachineCreationOptions,
  VirtualMachineDeleteResult,
  VirtualMachineRecipe,
  VirtualMachineRemovalPlan,
  VirtualMachineTemplate,
  VirtualMachineTemplateList,
  VirtualMachineXmlPreview
} from '@/shared/contracts/virtual-machines'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

type Schemas = OrchestratorApiSchemas

const osPresetIds = [
  'ubuntu',
  'debian',
  'fedora',
  'rhel',
  'arch',
  'opensuse',
  'linux',
  'windows-11',
  'windows-10',
  'windows-server',
  'freebsd',
  'other'
] as const satisfies readonly VirtualMachineRecipe['osPreset'][]
const firmwares = ['bios', 'uefi', 'uefi-secure'] as const satisfies readonly VirtualMachineRecipe['firmware'][]
const diskBuses = ['virtio', 'sata', 'scsi'] as const satisfies readonly VirtualMachineRecipe['diskBus'][]
const nicModels = ['virtio', 'e1000e', 'rtl8139'] as const satisfies readonly VirtualMachineRecipe['nicModel'][]
const videoModels = ['virtio', 'qxl', 'vga', 'bochs'] as const satisfies readonly VirtualMachineRecipe['video'][]
const cpuModes = ['host-passthrough', 'host-model'] as const satisfies readonly VirtualMachineRecipe['cpuMode'][]
const clocks = ['utc', 'localtime'] as const satisfies readonly VirtualMachineRecipe['clock'][]

const volumeRefSchema = contractObject<Schemas['VolumeRefDto']>()({ poolUuid: z.string(), volume: z.string() })

const recipeSchema = contractObject<VirtualMachineRecipe>()({
  osPreset: z.enum(osPresetIds),
  vcpus: z.number(),
  memoryMib: z.number(),
  firmware: z.enum(firmwares),
  tpm: z.boolean(),
  cpuMode: z.enum(cpuModes),
  diskBus: z.enum(diskBuses),
  nicModel: z.enum(nicModels),
  video: z.enum(videoModels),
  sound: z.boolean(),
  guestAgent: z.boolean(),
  clock: z.enum(clocks),
  hyperv: z.boolean(),
  disk: contractObject<Schemas['RecipeDiskDto']>()({
    kind: z.enum(['new', 'clone', 'existing']),
    poolUuid: z.string(),
    sizeBytes: z.number().nullable().optional(),
    format: z.string().optional(),
    from: volumeRefSchema.optional(),
    mode: z.enum(['copy', 'linked']).optional(),
    volume: z.string().optional()
  }).nullable(),
  cdrom: volumeRefSchema.nullable(),
  network: contractObject<Schemas['RecipeNetworkDto']>()({
    kind: z.enum(['network', 'bridge']),
    name: z.string(),
    mac: z.string().max(17).nullable().optional(),
    fixedIp: z.string().max(15).nullable().optional()
  }).nullable(),
  autostart: z.boolean()
})

const presetHardwareSchema = contractObject<Schemas['OsPresetHardwareDto']>()({
  vcpus: z.number(),
  memoryMib: z.number(),
  diskGib: z.number(),
  firmware: z.enum(firmwares),
  tpm: z.boolean(),
  diskBus: z.enum(diskBuses),
  nicModel: z.enum(nicModels),
  video: z.enum(videoModels),
  clock: z.enum(clocks),
  hyperv: z.boolean(),
  guestAgent: z.boolean(),
  sound: z.boolean()
})

export const creationOptionsSchema = contractObject<VirtualMachineCreationOptions>()({
  host: hostReadStatusSchema,
  capabilities: contractObject<Schemas['ProvisioningCapabilitiesDto']>()({
    arch: z.string(),
    machineType: z.string().nullable(),
    virtType: z.enum(['kvm', 'qemu']),
    cpuCount: z.number(),
    memoryMib: z.number(),
    maxVcpus: z.number().nullable(),
    firmware: z.object({ uefi: z.boolean(), secureBoot: z.boolean() }),
    tpm: z.boolean(),
    diskBuses: z.array(z.enum(diskBuses)),
    videoModels: z.array(z.enum(videoModels)),
    cpuModes: z.array(z.enum(cpuModes)),
    sound: z.boolean()
  }),
  presets: z.array(
    contractObject<Schemas['OsPresetDto']>()({
      id: z.enum(osPresetIds),
      osId: z.string().nullable(),
      icon: z.string().nullable(),
      family: z.enum(['linux', 'windows', 'bsd', 'other']),
      defaults: presetHardwareSchema,
      minimum: z.object({ memoryMib: z.number(), diskGib: z.number() })
    })
  ),
  pools: z.array(storagePoolSchema),
  volumes: z.array(volumeSchema),
  networks: z.array(networkSchema)
})

export const xmlPreviewSchema = contractObject<VirtualMachineXmlPreview>()({ xml: z.string() })

export const machineTemplateSchema = contractObject<VirtualMachineTemplate>()({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  hostId: z.string(),
  enabled: z.boolean(),
  maxPerUser: z.number().nullable(),
  ownedByCaller: z.number(),
  summary: contractObject<Schemas['TemplateSummaryDto']>()({
    osPreset: z.enum(osPresetIds),
    vcpus: z.number(),
    memoryMib: z.number(),
    diskBytes: z.number().nullable(),
    diskSource: z.enum(['new', 'clone', 'existing']).nullable(),
    firmware: z.enum(firmwares),
    hasInstallImage: z.boolean()
  }),
  recipe: recipeSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export const machineTemplateListSchema = contractObject<VirtualMachineTemplateList>()({
  templates: z.array(machineTemplateSchema)
})

export const removalPlanSchema = contractObject<VirtualMachineRemovalPlan>()({
  disks: z.array(
    contractObject<Schemas['RemovalPlanDiskDto']>()({
      target: z.string(),
      device: z.enum(['disk', 'cdrom', 'floppy', 'lun']),
      volume: contractObject<Schemas['RemovalVolumeDto']>()({
        poolUuid: z.string(),
        poolName: z.string(),
        name: z.string(),
        capacityBytes: z.number(),
        path: z.string()
      }).nullable(),
      source: z.string().nullable(),
      sharedWith: z.array(z.string()),
      deletable: z.boolean(),
      suggested: z.boolean()
    })
  )
})

export const deleteResultSchema = contractObject<VirtualMachineDeleteResult>()({
  host: hostReadStatusSchema,
  deleted: z.array(volumeRefSchema),
  failed: z.array(
    contractObject<Schemas['FailedVolumeDto']>()({ poolUuid: z.string(), volume: z.string(), reason: z.string() })
  )
})
