import { hostReadStatusSchema, inventoryWarningSchema } from '@rebroid/core/virtual-machines/common'
import { deviceKinds, keyboardLayouts } from '@rebroid/core/virtual-machines/limits'
import { z } from 'zod'
import { contractObject } from '../response-schema'
import type {
  VirtualMachineCompatibility,
  VirtualMachineConsoleInfo,
  VirtualMachineConsoleSessionMint,
  VirtualMachineConsoleSettings,
  VirtualMachineConsoleSetupResult,
  VirtualMachineDefinition,
  VirtualMachineDefinitionUpdate,
  VirtualMachineGuestInfo,
  VirtualMachineHealth,
  VirtualMachinePendingChanges,
  VirtualMachinePulses,
  VirtualMachineStatsRead,
  VirtualMachineStatsSample,
  VirtualMachineStoragePoolActionResponse,
  VirtualMachineStoragePoolList,
  VirtualMachineVolumeList
} from '@/shared/contracts/virtual-machines'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

type Schemas = OrchestratorApiSchemas

const keyboardLayout = z.enum(keyboardLayouts)

export const consoleSetupResultSchema = contractObject<VirtualMachineConsoleSetupResult>()({
  appliesAt: z.enum(['next-start', 'already'])
})

export const consoleSettingsSchema = contractObject<VirtualMachineConsoleSettings>()({ keyboardLayout })

const automationSchema = z.object({ automation: z.enum(['idle', 'active']), viewerInput: z.enum(['allow', 'block']) })

export const machineConsoleInfoSchema = contractObject<VirtualMachineConsoleInfo>()({
  vnc: z.object({
    state: z.enum(['ready', 'restart-required', 'setup-required', 'unreachable']),
    reason: z.enum(['no-vnc', 'tcp-listen', 'not-shared', 'outside-mounts']).nullable(),
    hasPassword: z.boolean().nullable()
  }),
  pointer: z.enum(['tablet', 'relative-only']),
  clipboard: z.object({
    state: z.enum(['agent-connected', 'agent-disconnected', 'unavailable']),
    reason: z.enum(['no-channel', 'spice-agent-channel', 'host-too-old', 'copypaste-off']).nullable()
  }),
  keyboardLayout,
  automation: automationSchema
})

const nullableNumber = z.number().nullable()

const machineStatsSchema = contractObject<VirtualMachineStatsSample>()({
  sampledAtMs: z.number(),
  cpuTimeNs: nullableNumber,
  vcpus: nullableNumber,
  memory: z.object({
    currentBytes: nullableNumber,
    maximumBytes: nullableNumber,
    availableBytes: nullableNumber,
    usedBytes: nullableNumber,
    residentBytes: nullableNumber
  }),
  disks: z.array(
    z.object({
      target: z.string(),
      readBytes: nullableNumber,
      writeBytes: nullableNumber,
      readRequests: nullableNumber,
      writeRequests: nullableNumber
    })
  ),
  interfaces: z.array(
    z.object({
      target: z.string(),
      receivedBytes: nullableNumber,
      sentBytes: nullableNumber,
      receivedPackets: nullableNumber,
      sentPackets: nullableNumber
    })
  )
})

const pulseFields = {
  at: nullableNumber,
  cpu: nullableNumber,
  memory: nullableNumber,
  memoryUsedBytes: nullableNumber,
  memoryTotalBytes: nullableNumber,
  history: z
    .object({ at: z.array(z.number()), cpu: z.array(z.number()), memory: z.array(z.number().nullable()) })
    .optional()
}

export const machinePulsesSchema = contractObject<VirtualMachinePulses>()({
  machines: z.array(z.object({ hostId: z.string(), uuid: z.string(), ...pulseFields })),
  hosts: z.array(z.object({ hostId: z.string(), ...pulseFields }))
})

export const machineStatsReadSchema = contractObject<VirtualMachineStatsRead>()({
  host: hostReadStatusSchema,
  stats: machineStatsSchema.nullable()
})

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

const nullableString = z.string().nullable()
const supportStatus = z.enum(['supported', 'unsupported', 'unknown'])

export const machinePendingChangesSchema = contractObject<VirtualMachinePendingChanges>()({
  running: z.boolean(),
  changes: z.array(
    z.object({
      scope: z.enum(['device', 'setting']),
      id: z.string(),
      kind: z.enum(deviceKinds).nullable(),
      summary: nullableString,
      area: z.enum(['processor', 'memory', 'boot', 'platform']).nullable(),
      change: z.enum(['added', 'removed', 'changed']),
      fields: z.array(z.object({ name: z.string(), running: nullableString, next: nullableString }))
    })
  ),
  xml: z.object({ running: z.string(), next: z.string() }).nullable()
})

export const machineCompatibilitySchema = contractObject<VirtualMachineCompatibility>()({
  target: z.object({
    emulator: nullableString,
    arch: nullableString,
    machine: nullableString,
    virtType: nullableString
  }),
  maxVcpus: nullableNumber,
  cpuModes: z.array(z.object({ name: z.string(), supported: z.boolean(), model: nullableString })),
  firmware: z.array(z.string()),
  secureBoot: z.boolean().nullable(),
  features: z.array(z.object({ name: z.string(), status: supportStatus })),
  options: z.record(z.string(), z.array(z.string())),
  checks: z.array(z.object({ subject: z.string(), path: z.string(), value: z.string(), status: supportStatus }))
})

export const machineHealthSchema = contractObject<VirtualMachineHealth>()({
  running: z.boolean(),
  disks: z.array(
    z.object({
      target: z.string(),
      device: z.string(),
      capacityBytes: nullableNumber,
      allocationBytes: nullableNumber,
      physicalBytes: nullableNumber,
      error: z.enum(['none', 'unspecified', 'no-space'])
    })
  ),
  memory: z
    .object({
      actualBytes: nullableNumber,
      availableBytes: nullableNumber,
      unusedBytes: nullableNumber,
      usableBytes: nullableNumber,
      diskCachesBytes: nullableNumber,
      swapInBytes: nullableNumber,
      swapOutBytes: nullableNumber,
      majorFaults: nullableNumber,
      residentBytes: nullableNumber,
      updatedAtMs: nullableNumber
    })
    .nullable(),
  messages: z.array(z.object({ kind: z.enum(['tainting', 'deprecation', 'io-error']), text: z.string() })),
  pendingChanges: z.number()
})

export const machineGuestInfoSchema = contractObject<VirtualMachineGuestInfo>()({
  running: z.boolean(),
  agent: z.enum(['connected', 'unavailable']),
  hostname: nullableString,
  os: z
    .object({
      id: nullableString,
      name: nullableString,
      version: nullableString,
      kernel: nullableString,
      machine: nullableString
    })
    .nullable(),
  timezone: nullableString,
  filesystems: z.array(
    z.object({
      mountpoint: z.string(),
      name: z.string(),
      type: z.string(),
      totalBytes: nullableNumber,
      usedBytes: nullableNumber,
      disks: z.array(z.string())
    })
  ),
  addresses: z.array(
    z.object({
      source: z.enum(['agent', 'lease', 'arp']),
      status: z.enum(['ok', 'unavailable']),
      interfaces: z.array(
        z.object({
          name: z.string(),
          mac: nullableString,
          addresses: z.array(z.object({ address: z.string(), prefix: z.number(), family: z.enum(['ipv4', 'ipv6']) }))
        })
      )
    })
  ),
  readAtMs: z.number()
})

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

export const consoleSessionMintSchema = contractObject<VirtualMachineConsoleSessionMint>()({
  sessionId: z.string(),
  path: z.string(),
  expiresAt: z.string(),
  capabilities: z.object({ control: z.boolean(), clipboard: z.boolean() }),
  clipboard: z.enum(['agent-connected', 'agent-disconnected', 'unavailable']),
  pointer: z.enum(['tablet', 'relative-only']),
  resizable: z.literal('unknown')
})
