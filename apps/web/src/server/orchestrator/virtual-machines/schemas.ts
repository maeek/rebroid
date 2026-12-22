import { machineIconKeys } from '@rebroid/core/machines/icons'
import { z } from 'zod'
import { deviceKinds } from '@/shared/model/virtual-machines/device-kinds'
import { keyboardLayouts } from '@/shared/model/virtual-machines/keyboard-layouts'
import { contractObject } from '../response-schema'
import type {
  HostReadStatus,
  VirtualMachineActionResponse,
  VirtualMachineAnnotation,
  VirtualMachineCompatibility,
  VirtualMachineConsoleInfo,
  VirtualMachineConsoleSessionMint,
  VirtualMachineConsoleSettings,
  VirtualMachineConsoleSetupResult,
  VirtualMachineCreateResponse,
  VirtualMachineAgentCommand,
  VirtualMachineCreatedHost,
  VirtualMachineDefinition,
  VirtualMachineDefinitionUpdate,
  VirtualMachineGuestInfo,
  VirtualMachineHealth,
  VirtualMachineHost,
  VirtualMachineHostEnrolment,
  VirtualMachineHostPublicKey,
  VirtualMachineHostResources,
  VirtualMachineList,
  VirtualMachineNetworkActionResponse,
  VirtualMachineNetworkConfig,
  VirtualMachineNetworkConfigUpdate,
  VirtualMachineNetworkCreateResponse,
  VirtualMachineNetworkDhcpLease,
  VirtualMachineNetworkList,
  VirtualMachineNetworkSettings,
  VirtualMachineNetworkXml,
  VirtualMachinePendingChanges,
  VirtualMachinePulses,
  VirtualMachineSnapshot,
  VirtualMachineStatsRead,
  VirtualMachineStatsSample,
  VirtualMachineStoragePoolActionResponse,
  VirtualMachineStoragePoolList,
  VirtualMachineStreamToken,
  VirtualMachineSummary,
  VirtualMachineVolumeList,
  VirtualMachineXml
} from '@/shared/contracts/virtual-machines'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

type Schemas = OrchestratorApiSchemas

const hostStateName = z.enum([
  'disabled',
  'not-enrolled',
  'connecting',
  'connected',
  'unreachable',
  'unsupported',
  'host-key-changed'
])
const hostKind = z.enum(['local', 'agent', 'ssh'])

const warningSchema = z.object({ code: z.literal('xml-unreadable'), message: z.string() })

export const hostReadStatusSchema = contractObject<HostReadStatus>()({
  hostId: z.string(),
  name: z.string(),
  kind: hostKind,
  state: hostStateName,
  available: z.boolean(),
  stale: z.boolean(),
  refreshedAt: z.string().nullable()
})

const machineSummarySchema = contractObject<VirtualMachineSummary>()({
  hostId: z.string(),
  uuid: z.string(),
  name: z.string(),
  state: z.enum(['running', 'blocked', 'paused', 'shutting-down', 'shutoff', 'crashed', 'suspended', 'unknown']),
  stateReason: z.string() as z.ZodType<VirtualMachineSummary['stateReason']>,
  vcpus: z.number().nullable(),
  memoryBytes: z.number().nullable(),
  firmware: z.object({ type: z.enum(['bios', 'uefi']), secureBoot: z.boolean() }).nullable(),
  autostart: z.boolean(),
  persistent: z.boolean(),
  ownerUserId: z.string().nullable(),
  warning: warningSchema.optional(),
  tags: z.array(z.string()),
  note: z.string(),
  displayName: z.string().nullable(),
  icon: z.enum(machineIconKeys).nullable(),
  osIcon: z.enum(machineIconKeys).nullable()
})

export const machineListSchema = contractObject<VirtualMachineList>()({
  hosts: z.array(hostReadStatusSchema),
  machines: z.array(machineSummarySchema)
})

const diskSchema = z.object({
  target: z.string(),
  bus: z.string().nullable(),
  device: z.enum(['disk', 'cdrom', 'floppy', 'lun']),
  source: z
    .object({
      kind: z.enum(['file', 'block', 'directory', 'volume', 'network', 'other']),
      path: z.string().optional(),
      pool: z.string().optional(),
      volume: z.string().optional(),
      protocol: z.string().optional(),
      name: z.string().nullable().optional()
    })
    .nullable()
})

const interfaceSchema = z.object({
  mac: z.string(),
  model: z.string().nullable(),
  attachment: z.object({
    kind: z.enum(['network', 'bridge', 'direct', 'other']),
    network: z.string().optional(),
    bridge: z.string().optional(),
    device: z.string().optional(),
    type: z.string().optional()
  })
})

const graphicsSchema = z.object({
  type: z.string(),
  listen: z.object({
    kind: z.enum(['address', 'socket', 'network', 'none']),
    address: z.string().optional(),
    port: z.number().nullable().optional(),
    path: z.string().nullable().optional(),
    network: z.string().optional()
  })
})

/** The orchestrator's machine detail: the BFF removes the hardware before an account without the permission sees it. */
export const machineDetailResponseSchema = contractObject<Schemas['MachineDetailResponseDto']>()({
  host: hostReadStatusSchema,
  machine: machineSummarySchema.and(
    z.object({ disks: z.array(diskSchema), interfaces: z.array(interfaceSchema), graphics: z.array(graphicsSchema) })
  )
})

/** Every machine of a host with its disks and interfaces, for finding what uses a network or volume. */
export const machineHardwareListSchema = contractObject<Schemas['MachineHardwareListDto']>()({
  host: hostReadStatusSchema,
  machines: z.array(
    z.object({
      uuid: z.string(),
      name: z.string(),
      disks: z.array(diskSchema),
      interfaces: z.array(interfaceSchema)
    })
  )
})

export const machineActionResponseSchema = contractObject<VirtualMachineActionResponse>()({
  host: hostReadStatusSchema,
  machine: machineSummarySchema
})

export const machineCreateResponseSchema = contractObject<VirtualMachineCreateResponse>()({
  host: hostReadStatusSchema,
  machine: machineSummarySchema,
  incomplete: z.array(z.enum(['autostart']))
})

export const machineAnnotationSchema = contractObject<VirtualMachineAnnotation>()({
  hostId: z.string(),
  uuid: z.string(),
  ownerUserId: z.string().nullable(),
  tags: z.array(z.string()),
  note: z.string(),
  displayName: z.string().nullable(),
  icon: z.enum(machineIconKeys).nullable()
})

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

export const machineXmlSchema = contractObject<VirtualMachineXml>()({
  host: hostReadStatusSchema,
  xml: z.string()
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
  tuning: z.record(z.string().max(40), z.string().max(16384)).optional(),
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

const hostStateSchema = z.object({
  state: hostStateName,
  since: z.string().optional(),
  reason: z.object({ code: z.string(), message: z.string() }).optional(),
  info: z
    .object({ hostname: z.string(), libvirtVersion: z.string(), qemuVersion: z.string(), kvm: z.boolean() })
    .optional()
})

export const hostSchema = contractObject<VirtualMachineHost>()({
  id: z.string(),
  name: z.string(),
  kind: hostKind,
  enabled: z.boolean(),
  agent: z
    .object({
      version: z.string(),
      address: z.string(),
      duplicate: z.object({ at: z.string(), address: z.string() }).nullable()
    })
    .nullable(),
  openEnrolment: z
    .object({
      refusal: z
        .object({ reason: z.enum(['incompatible', 'not-ready', 'other-host']), at: z.string(), address: z.string() })
        .nullable()
    })
    .nullable(),
  ssh: z
    .object({
      address: z.string(),
      port: z.number(),
      username: z.string(),
      pinnedFingerprint: z.string().nullable(),
      presentedFingerprint: z.string().nullable(),
      keyAuthorized: z.boolean()
    })
    .nullable(),
  state: hostStateSchema
})

export const hostResourcesSchema = contractObject<VirtualMachineHostResources>()({
  collectedAt: z.string(),
  cpuCount: z.number(),
  cpu: contractObject<Schemas['HostCpuDto']>()({
    userNs: z.number(),
    kernelNs: z.number(),
    idleNs: z.number(),
    iowaitNs: z.number()
  }),
  memory: contractObject<Schemas['HostMemoryDto']>()({
    totalKib: z.number(),
    freeKib: z.number(),
    buffersKib: z.number(),
    cachedKib: z.number()
  })
})

export const hostListSchema = z.array(hostSchema)

export const hostAgentCommandSchema = contractObject<VirtualMachineAgentCommand>()({
  command: z.string(),
  compose: z.string()
})

export const hostEnrolmentSchema = contractObject<VirtualMachineHostEnrolment>()({
  command: z.string(),
  compose: z.string(),
  expiresAt: z.string()
})

export const hostPublicKeySchema = contractObject<VirtualMachineHostPublicKey>()({
  publicKey: z.string(),
  authorizedKey: z.string(),
  suggestedSshdConfig: z.string(),
  pending: z.boolean()
})

export const createdHostSchema = contractObject<VirtualMachineCreatedHost>()({
  host: hostSchema,
  enrolment: hostEnrolmentSchema.nullable(),
  publicKey: hostPublicKeySchema.nullable()
})

export const networkSchema = contractObject<Schemas['NetworkDto']>()({
  hostId: z.string(),
  uuid: z.string(),
  name: z.string(),
  state: z.enum(['active', 'inactive']),
  autostart: z.boolean(),
  forward: z
    .enum(['isolated', 'nat', 'route', 'open', 'bridge', 'private', 'vepa', 'passthrough', 'hostdev', 'other'])
    .nullable(),
  bridge: z.string().nullable(),
  ipRanges: z.array(
    z.object({
      family: z.enum(['ipv4', 'ipv6']),
      address: z.string(),
      prefix: z.number().nullable(),
      dhcpRanges: z.array(z.object({ start: z.string(), end: z.string() }))
    })
  ),
  warning: warningSchema.optional()
})

export const networkListSchema = contractObject<VirtualMachineNetworkList>()({
  host: hostReadStatusSchema,
  networks: z.array(networkSchema)
})

export const networkActionResponseSchema = contractObject<VirtualMachineNetworkActionResponse>()({
  host: hostReadStatusSchema,
  network: networkSchema
})

export const networkCreateResponseSchema = contractObject<VirtualMachineNetworkCreateResponse>()({
  host: hostReadStatusSchema,
  network: networkSchema,
  incomplete: z.array(z.enum(['start', 'autostart']))
})

export const networkXmlSchema = contractObject<VirtualMachineNetworkXml>()({
  host: hostReadStatusSchema,
  xml: z.string()
})

const networkRateSchema = contractObject<Schemas['NetworkRateDto']>()({
  average: z.number(),
  peak: z.number().nullable(),
  burst: z.number().nullable()
})

const networkBandwidthSchema = contractObject<Schemas['NetworkBandwidthDto']>()({
  inbound: networkRateSchema.nullable(),
  outbound: networkRateSchema.nullable()
})

const networkSettingsSchema = contractObject<VirtualMachineNetworkSettings>()({
  forward: contractObject<Schemas['NetworkForwardSettingsDto']>()({
    mode: z.enum(['isolated', 'nat', 'route', 'open', 'bridge', 'private', 'vepa', 'passthrough']),
    device: z.string().nullable(),
    interfaces: z.array(z.string()),
    natPorts: contractObject<Schemas['NetworkNatPortsDto']>()({ start: z.number(), end: z.number() }).nullable()
  }),
  bridge: contractObject<Schemas['NetworkBridgeSettingsDto']>()({
    name: z.string().nullable(),
    stp: z.boolean(),
    delay: z.number().nullable()
  }),
  mtu: z.number().nullable(),
  domain: contractObject<Schemas['NetworkDomainSettingsDto']>()({
    name: z.string().nullable(),
    localOnly: z.boolean()
  }),
  ips: z.array(
    contractObject<Schemas['NetworkIpSettingsDto']>()({
      family: z.enum(['ipv4', 'ipv6']),
      address: z.string(),
      prefix: z.number(),
      dhcp: contractObject<Schemas['NetworkDhcpSettingsDto']>()({
        ranges: z.array(
          contractObject<Schemas['NetworkDhcpRangeSettingsDto']>()({ start: z.string(), end: z.string() })
        ),
        hosts: z.array(
          contractObject<Schemas['NetworkDhcpHostDto']>()({
            mac: z.string().nullable(),
            name: z.string().nullable(),
            ip: z.string()
          })
        )
      }).nullable()
    })
  ),
  dns: contractObject<Schemas['NetworkDnsSettingsDto']>()({
    enabled: z.boolean(),
    forwarders: z.array(z.string()),
    hosts: z.array(contractObject<Schemas['NetworkDnsHostDto']>()({ ip: z.string(), hostnames: z.array(z.string()) }))
  }),
  portGroups: z.array(
    contractObject<Schemas['NetworkPortGroupDto']>()({
      name: z.string(),
      isDefault: z.boolean(),
      vlanTag: z.number().nullable(),
      bandwidth: networkBandwidthSchema.nullable()
    })
  ),
  bandwidth: networkBandwidthSchema
})

export const networkConfigSchema = contractObject<VirtualMachineNetworkConfig>()({
  revision: z.string(),
  name: z.string(),
  active: z.boolean(),
  xml: z.string(),
  settings: networkSettingsSchema.nullable(),
  restartPending: z.boolean()
})

export const networkConfigUpdateSchema = contractObject<VirtualMachineNetworkConfigUpdate>()({
  config: networkConfigSchema,
  live: z.enum(['applied', 'restart', 'inactive'])
})

export const networkDhcpLeaseListSchema = contractObject<Schemas['NetworkDhcpLeaseListDto']>()({
  leases: z.array(
    contractObject<VirtualMachineNetworkDhcpLease>()({
      interfaceName: z.string(),
      family: z.enum(['ipv4', 'ipv6']),
      ip: z.string(),
      prefix: z.number(),
      mac: z.string().nullable(),
      hostname: z.string().nullable(),
      clientId: z.string().nullable(),
      expiresAt: z.string().nullable()
    })
  )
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
  warning: warningSchema.optional()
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
  warning: warningSchema.optional()
})

export const volumeListSchema = contractObject<VirtualMachineVolumeList>()({
  host: hostReadStatusSchema,
  poolUuid: z.string(),
  volumes: z.array(volumeSchema),
  refreshedAt: z.string().nullable()
})

export const virtualMachineStreamTokenSchema = contractObject<VirtualMachineStreamToken>()({
  token: z.string(),
  expiresAt: z.string()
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

const snapshotLocation = z.enum(['internal', 'external', 'none'])

export const machineSnapshotSchema = contractObject<VirtualMachineSnapshot>()({
  name: z.string(),
  description: nullableString,
  createdAtMs: nullableNumber,
  state: z.string(),
  parent: nullableString,
  current: z.boolean(),
  memory: snapshotLocation,
  disks: z.array(z.object({ target: z.string(), location: snapshotLocation }))
})

export const machineSnapshotListSchema = z.array(machineSnapshotSchema)
