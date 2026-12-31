import { listOf, schemaOf } from '@rebroid/agent-protocol';
import { z } from 'zod';
import type {
  ConsoleSetupResult,
  MachineConsoleInfo,
  MachineRun,
  MachineScreenshot,
} from '../contracts/libvirt-console.port';
import type {
  HostId,
  HostInfo,
  HostReasonCode,
  SafeReason,
} from '../contracts/libvirt-host';
import type { HostResources } from '../contracts/libvirt-host-resources';
import type { InventoryWarning } from '../contracts/libvirt-inventory-warning';
import type { HostSnapshot } from '../contracts/libvirt-inventory.port';
import type {
  DiskDevice,
  DiskSource,
  GraphicsListen,
  MachineDetail,
  MachineState,
  MachineStateReason,
  NetworkAttachment,
} from '../contracts/libvirt-machine';
import {
  definitionDeviceKinds,
  type DefinitionDevice,
  type DefinitionError,
  type HostDevice,
  type LibvirtMachineDefinitionPort,
  type MachineDefinition,
  type MachineDefinitionOutcome,
  DefinitionDifference,
  DiscardDifferences,
} from '../contracts/libvirt-machine-definition';
import type {
  GuestInterface,
  MachineCompatibility,
  MachineDiskHealth,
  MachineGuestInfo,
  MachineHealth,
  MachineMemoryHealth,
  MachinePendingChanges,
  PendingFieldChange,
  SupportStatus,
} from '../contracts/libvirt-machine-insights';
import type {
  ImportPlan,
  ImportPresence,
  ImportReachKind,
} from '../contracts/libvirt-machine-import';
import type {
  BlueprintVolumeRef,
  ProvisioningCapabilities,
  RemovalDisk,
  RemovalReport,
} from '../contracts/libvirt-machine-provisioning';
import type {
  MachineSnapshot,
  SnapshotLocation,
} from '../contracts/libvirt-machine-snapshots';
import type {
  MachineStats,
  MachineStatsOfHost,
} from '../contracts/libvirt-machine-stats';
import type {
  BackingImage,
  BlockJob,
  MachineBackup,
  MachineCheckpoint,
  MachineJobStats,
  MachineStorageDisk,
  MediaOutcome,
} from '../contracts/libvirt-machine-storage';
import type {
  BandwidthLimits,
  BlockIoTune,
  HostTuningFacts,
  InterfaceBandwidth,
  LifecycleAction,
  LifecycleActions,
  MachineScheduler,
  MachineTuning,
  MemoryLimits,
  NumaTuning,
  SchedulerParameters,
} from '../contracts/libvirt-machine-tuning';
import type { NetworkSummary } from '../contracts/libvirt-network';
import type {
  NetworkDhcpLease,
  NetworkDocuments,
} from '../contracts/libvirt-network-config';
import type {
  StoragePoolSummary,
  VolumeSummary,
} from '../contracts/libvirt-storage';
import {
  blockIoLimitFields,
  memoryLimitFields,
  schedulerFields,
} from '../tuning/typed-params';
import { MAX_XML_LENGTH } from './args';
import { optionalProperties } from './schema-of';

// What the orchestrator accepts from an agent. Unknown properties are dropped,
// so a newer agent may send more.

export const text = z.string().max(65_536);
export const count = z.number();
const maybeText = text.nullable();
export const xml = z.string().max(MAX_XML_LENGTH);
export const uuid = z.string().max(64);
/** Of what an activity entry or a list row names. */
const name = z.string().max(1_024);
const maybeNumber = z.number().nullable();
const hostId: z.ZodType<HostId> = text;

/** The answer of an operation that has none. */
export const nothing = z.void();

const warning = schemaOf<InventoryWarning>()(
  z.object({ code: z.literal('xml-unreadable'), message: text }),
).optional();

const machineState = schemaOf<MachineState>()(
  z.enum([
    'running',
    'blocked',
    'paused',
    'shutting-down',
    'shutoff',
    'crashed',
    'suspended',
    'unknown',
  ]),
);

const machineStateReason = schemaOf<MachineStateReason>()(
  z.enum([
    'unknown',
    'booted',
    'migrated',
    'restored',
    'from-snapshot',
    'unpaused',
    'migration-canceled',
    'save-canceled',
    'wakeup',
    'crashed',
    'postcopy',
    'postcopy-failed',
    'user',
    'migration',
    'save',
    'dump',
    'io-error',
    'watchdog',
    'shutting-down',
    'snapshot',
    'starting-up',
    'api-error',
    'shutdown',
    'destroyed',
    'failed',
    'daemon',
    'panicked',
  ]),
);

const diskDevice = schemaOf<DiskDevice>()(
  z.enum(['disk', 'cdrom', 'floppy', 'lun']),
);

const diskSource = schemaOf<DiskSource>()(
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('file'), path: text }),
    z.object({ kind: z.literal('block'), path: text }),
    z.object({ kind: z.literal('directory'), path: text }),
    z.object({ kind: z.literal('volume'), pool: text, volume: text }),
    z.object({ kind: z.literal('network'), protocol: text, name: maybeText }),
    z.object({ kind: z.literal('other') }),
  ]),
);

const machineFirmware = z.object({
  type: z.enum(['bios', 'uefi']),
  secureBoot: z.boolean(),
});

const attachment = schemaOf<NetworkAttachment>()(
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('network'), network: text }),
    z.object({ kind: z.literal('bridge'), bridge: text }),
    z.object({ kind: z.literal('direct'), device: text }),
    z.object({ kind: z.literal('other'), type: text }),
  ]),
);

const graphicsListen = schemaOf<GraphicsListen>()(
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('address'), address: text, port: maybeNumber }),
    z.object({ kind: z.literal('socket'), path: maybeText }),
    z.object({ kind: z.literal('network'), network: text }),
    z.object({ kind: z.literal('none') }),
  ]),
);

export const machine = schemaOf<MachineDetail>()(
  z.object({
    hostId,
    uuid,
    name,
    state: machineState,
    stateReason: machineStateReason,
    vcpus: maybeNumber,
    memoryBytes: maybeNumber,
    firmware: machineFirmware.nullable(),
    osId: maybeText,
    autostart: z.boolean(),
    persistent: z.boolean(),
    restartNeeded: z.boolean().optional(),
    warning,
    disks: listOf(
      z.object({
        target: text,
        bus: maybeText,
        device: diskDevice,
        source: diskSource.nullable(),
      }),
    ),
    interfaces: listOf(z.object({ mac: text, model: maybeText, attachment })),
    graphics: listOf(z.object({ type: text, listen: graphicsListen })),
  }),
);

export const network = schemaOf<NetworkSummary>()(
  z.object({
    hostId,
    uuid,
    name,
    state: z.enum(['active', 'inactive']),
    autostart: z.boolean(),
    forward: z
      .enum([
        'isolated',
        'nat',
        'route',
        'open',
        'bridge',
        'private',
        'vepa',
        'passthrough',
        'hostdev',
        'other',
      ])
      .nullable(),
    bridge: maybeText,
    ipRanges: listOf(
      z.object({
        family: z.enum(['ipv4', 'ipv6']),
        address: text,
        prefix: maybeNumber,
        dhcpRanges: listOf(z.object({ start: text, end: text })),
      }),
    ),
    warning,
  }),
);

export const pool = schemaOf<StoragePoolSummary>()(
  z.object({
    hostId,
    uuid,
    name,
    state: z.enum([
      'inactive',
      'building',
      'running',
      'degraded',
      'inaccessible',
    ]),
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
        'other',
      ])
      .nullable(),
    path: maybeText,
    warning,
  }),
);

export const volume = schemaOf<VolumeSummary>()(
  z.object({
    hostId,
    poolUuid: uuid,
    name: text,
    format: maybeText,
    capacityBytes: maybeNumber,
    allocationBytes: maybeNumber,
    warning,
  }),
);

export const hostSnapshot = schemaOf<HostSnapshot>()(
  z.object({
    machines: listOf(machine),
    networks: listOf(network),
    pools: listOf(pool),
  }),
);

export const hostResources = schemaOf<HostResources>()(
  z.object({
    collectedAtMs: z.number(),
    cpuCount: z.number(),
    cpu: z.object({
      userNs: z.number(),
      kernelNs: z.number(),
      idleNs: z.number(),
      iowaitNs: z.number(),
    }),
    memory: z.object({
      totalKib: z.number(),
      freeKib: z.number(),
      buffersKib: z.number(),
      cachedKib: z.number(),
    }),
  }),
);

export const machineStats = schemaOf<MachineStats>()(
  z.object({
    sampledAtMs: z.number(),
    cpuTimeNs: maybeNumber,
    vcpus: maybeNumber,
    memory: z.object({
      currentBytes: maybeNumber,
      maximumBytes: maybeNumber,
      availableBytes: maybeNumber,
      usedBytes: maybeNumber,
      residentBytes: maybeNumber,
    }),
    disks: listOf(
      z.object({
        target: text,
        readBytes: maybeNumber,
        writeBytes: maybeNumber,
        readRequests: maybeNumber,
        writeRequests: maybeNumber,
      }),
    ),
    interfaces: listOf(
      z.object({
        target: text,
        receivedBytes: maybeNumber,
        sentBytes: maybeNumber,
        receivedPackets: maybeNumber,
        sentPackets: maybeNumber,
      }),
    ),
  }),
);

export const machineStatsOfHost = schemaOf<MachineStatsOfHost>()(
  z.object({ uuid, stats: machineStats }),
);

export const consoleInfo = schemaOf<MachineConsoleInfo>()(
  z.object({
    ref: z.object({ hostId, uuid }),
    runId: maybeNumber,
    vnc: z.discriminatedUnion('state', [
      z.object({
        state: z.literal('ready'),
        socket: z.object({ path: maybeText }),
        passwordSet: z.boolean(),
      }),
      z.object({ state: z.literal('restart-required') }),
      z.object({
        state: z.literal('setup-required'),
        reason: z.enum(['no-vnc', 'tcp-listen', 'not-shared']),
      }),
      z.object({
        state: z.literal('unreachable'),
        reason: z.literal('outside-mounts'),
      }),
    ]),
    pointer: z.enum(['tablet', 'relative-only']),
    clipboard: z.discriminatedUnion('state', [
      z.object({ state: z.literal('agent-connected') }),
      z.object({ state: z.literal('agent-disconnected') }),
      z.object({
        state: z.literal('unavailable'),
        reason: z.enum([
          'no-channel',
          'spice-agent-channel',
          'host-too-old',
          'copypaste-off',
        ]),
        afterRestart: z.boolean().optional(),
      }),
    ]),
  }),
);

export const mediaOutcome = schemaOf<MediaOutcome>()(
  z.object({ appliesAt: z.enum(['now', 'next-start']) }),
);

export const machineRun = schemaOf<MachineRun>()(
  z.object({ runId: maybeNumber, state: machineState }),
);

export const machineScreenshot = schemaOf<MachineScreenshot>()(
  z.object({
    pngBase64: z.base64().max(2 * 1024 * 1024),
    width: z.number(),
    height: z.number(),
  }),
);

export const consoleSetup = schemaOf<ConsoleSetupResult>()(
  z.object({ appliesAt: z.enum(['next-start', 'already']) }),
);

const definitionDevice = schemaOf<DefinitionDevice>()(
  z.object({
    id: text,
    kind: z.enum(definitionDeviceKinds),
    summary: text,
    fields: z.record(text, z.union([text, z.number(), z.boolean(), z.null()])),
    xml,
  }),
);

export const machineDefinition = schemaOf<MachineDefinition>()(
  z.object({
    tuning: z.record(text, text).optional(),
    revision: text,
    vcpus: maybeNumber,
    memoryMiB: maybeNumber,
    devices: listOf(definitionDevice),
    persistent: z.boolean(),
    running: z.boolean(),
  }),
);

const definitionError = schemaOf<DefinitionError>()(
  z.object({
    deviceId: maybeText,
    field: maybeText,
    code: z.enum([
      'required',
      'invalid',
      'duplicate',
      'immutable',
      'unsupported',
      'not_found',
      'limit',
      'xml_invalid',
      'kind_changed',
      'id_changed',
      'rejected',
    ]),
  }),
);

const refusedChange = z.object({
  status: z.literal('invalid'),
  errors: listOf(definitionError),
});
const staleChange = z.object({ status: z.literal('stale') });

export const definitionPreview = schemaOf<
  Awaited<ReturnType<LibvirtMachineDefinitionPort['preview']>>
>()(
  z.union([
    z.object({ xml, definition: machineDefinition }),
    staleChange,
    refusedChange,
  ]),
);

export const definitionOutcome = schemaOf<MachineDefinitionOutcome>()(
  z.discriminatedUnion('status', [
    z.object({
      status: z.literal('applied'),
      definition: machineDefinition,
      appliesAt: z.enum(['next-start', 'already']),
    }),
    refusedChange,
    staleChange,
  ]),
);

export const hostDevice = schemaOf<HostDevice>()(
  z.object({ name: text, type: z.enum(['pci', 'usb', 'mdev']), source: text }),
);

const fieldChange = schemaOf<PendingFieldChange>()(
  z.object({ name: text, running: maybeText, next: maybeText }),
);

export const pendingChanges = schemaOf<MachinePendingChanges>()(
  z.object({
    running: z.boolean(),
    changes: listOf(
      z.discriminatedUnion('scope', [
        z.object({
          scope: z.literal('device'),
          id: text,
          kind: z.enum(definitionDeviceKinds),
          summary: text,
          change: z.enum(['added', 'removed', 'changed']),
          fields: listOf(fieldChange),
        }),
        z.object({
          scope: z.literal('setting'),
          id: text,
          area: z.enum(['processor', 'memory', 'boot', 'platform']),
          change: z.literal('changed'),
          fields: listOf(fieldChange),
        }),
      ]),
    ),
    xml: z.object({ running: xml, next: xml }).nullable(),
  }),
);

const supportStatus = schemaOf<SupportStatus>()(
  z.enum(['supported', 'unsupported', 'unknown']),
);

export const compatibility = schemaOf<MachineCompatibility>()(
  z.object({
    target: z.object({
      emulator: maybeText,
      arch: maybeText,
      machine: maybeText,
      virtType: maybeText,
    }),
    maxVcpus: maybeNumber,
    cpuModes: listOf(
      z.object({ name: text, supported: z.boolean(), model: maybeText }),
    ),
    firmware: listOf(text),
    secureBoot: z.boolean().nullable(),
    features: listOf(z.object({ name: text, status: supportStatus })),
    options: z.record(text, listOf(text)),
    checks: listOf(
      z.object({
        subject: text,
        path: text,
        value: text,
        status: supportStatus,
      }),
    ),
  }),
);

const diskHealth = schemaOf<MachineDiskHealth>()(
  z.object({
    target: text,
    device: text,
    capacityBytes: maybeNumber,
    allocationBytes: maybeNumber,
    physicalBytes: maybeNumber,
    error: z.enum(['none', 'unspecified', 'no-space']),
  }),
);

const memoryHealth = schemaOf<MachineMemoryHealth>()(
  z.object({
    actualBytes: maybeNumber,
    availableBytes: maybeNumber,
    unusedBytes: maybeNumber,
    usableBytes: maybeNumber,
    diskCachesBytes: maybeNumber,
    swapInBytes: maybeNumber,
    swapOutBytes: maybeNumber,
    majorFaults: maybeNumber,
    residentBytes: maybeNumber,
    updatedAtMs: maybeNumber,
  }),
);

export const machineHealth = schemaOf<MachineHealth>()(
  z.object({
    running: z.boolean(),
    disks: listOf(diskHealth),
    memory: memoryHealth.nullable(),
    messages: listOf(
      z.object({
        kind: z.enum(['tainting', 'deprecation', 'io-error']),
        text,
      }),
    ),
    pendingChanges: z.number(),
  }),
);

const guestInterface = schemaOf<GuestInterface>()(
  z.object({
    name: text,
    mac: maybeText,
    addresses: listOf(
      z.object({
        address: text,
        prefix: z.number(),
        family: z.enum(['ipv4', 'ipv6']),
      }),
    ),
  }),
);

export const guestInfo = schemaOf<MachineGuestInfo>()(
  z.object({
    running: z.boolean(),
    agent: z.enum(['connected', 'unavailable']),
    hostname: maybeText,
    os: z
      .object({
        id: maybeText,
        name: maybeText,
        version: maybeText,
        kernel: maybeText,
        machine: maybeText,
      })
      .nullable(),
    timezone: maybeText,
    filesystems: listOf(
      z.object({
        mountpoint: text,
        name: text,
        type: text,
        totalBytes: maybeNumber,
        usedBytes: maybeNumber,
        disks: listOf(text),
      }),
    ),
    addresses: listOf(
      z.object({
        source: z.enum(['agent', 'lease', 'arp']),
        status: z.enum(['ok', 'unavailable']),
        interfaces: listOf(guestInterface),
      }),
    ),
    readAtMs: z.number(),
  }),
);

export const provisioningCapabilities = schemaOf<ProvisioningCapabilities>()(
  z.object({
    arch: text,
    machineType: maybeText,
    virtType: z.enum(['kvm', 'qemu']),
    cpuCount: z.number(),
    memoryMib: z.number(),
    maxVcpus: maybeNumber,
    firmware: z.object({ uefi: z.boolean(), secureBoot: z.boolean() }),
    tpm: z.boolean(),
    diskBuses: listOf(z.enum(['virtio', 'sata', 'scsi'])),
    videoModels: listOf(z.enum(['virtio', 'qxl', 'vga', 'bochs'])),
    cpuModes: listOf(z.enum(['host-passthrough', 'host-model'])),
    sound: z.boolean(),
  }),
);

export const createdObject = z.object({ uuid });

const presence = schemaOf<ImportPresence>()(
  z.enum(['found', 'missing', 'unchecked']),
);

const reachKinds: readonly ImportReachKind[] = [
  'qemu_arguments',
  'host_device',
  'shared_folder',
  'host_file',
  'disk_chain',
  'network_disk',
  'script',
  'host_channel',
  'network_listen',
  'unconfined',
  'other',
];

/** A newer agent may know more kinds. */
const reachKind = text.transform(
  (value) => reachKinds.find((known) => known === value) ?? 'other',
);

export const importPlan = schemaOf<ImportPlan>()(
  z.object({
    xml,
    arch: text,
    machineType: maybeText,
    osId: maybeText,
    vcpus: maybeNumber,
    memoryBytes: maybeNumber,
    firmware: machineFirmware,
    tpm: z.boolean(),
    disks: listOf(
      z.object({
        target: text,
        device: diskDevice,
        source: maybeText,
        presence,
        volume: z.object({ pool: text, name: text, path: text }).nullable(),
      }),
    ),
    interfaces: listOf(
      z.object({ mac: maybeText, model: maybeText, attachment, presence }),
    ),
    reach: listOf(
      z.object({
        kind: reachKind,
        part: text,
        value: maybeText,
        device: z.object({ presence, name: maybeText }).nullable(),
      }),
    ),
    changes: listOf(
      z.object({
        code: z.enum([
          'uuid',
          'mac',
          'emulator',
          'machine_type',
          'loader',
          'nvram',
          'video',
          'spice',
          'accelerator',
          'console',
        ]),
        from: maybeText,
        to: maybeText,
      }),
    ),
    warnings: listOf(
      z.object({
        code: z.enum([
          'tpm_state',
          'cpu_mode',
          'cpu_model',
          'vcpus',
          'memory',
          'machine_type',
          'uefi',
          'secure_boot',
          'no_kvm',
        ]),
        value: maybeText,
        limit: maybeText,
      }),
    ),
  }),
);

export const removalDisk = schemaOf<RemovalDisk>()(
  z.object({
    target: text,
    device: diskDevice,
    volume: z
      .object({
        poolUuid: uuid,
        poolName: text,
        name: text,
        capacityBytes: z.number(),
        path: text,
      })
      .nullable(),
    source: maybeText,
  }),
);

const blueprintVolume = schemaOf<BlueprintVolumeRef>()(
  z.object({ poolUuid: uuid, volume: text }),
);

export const removalReport: z.ZodType<RemovalReport> = z.object({
  deleted: listOf(blueprintVolume),
  failed: listOf(z.object({ poolUuid: uuid, volume: text, reason: text })),
});

const snapshotLocation = schemaOf<SnapshotLocation>()(
  z.enum(['internal', 'external', 'none']),
);

export const machineSnapshot = schemaOf<MachineSnapshot>()(
  z.object({
    name: text,
    description: maybeText,
    createdAtMs: maybeNumber,
    state: text,
    parent: maybeText,
    current: z.boolean(),
    memory: snapshotLocation,
    disks: listOf(z.object({ target: text, location: snapshotLocation })),
  }),
);

export const definitionDifference = schemaOf<DefinitionDifference>()(
  z.discriminatedUnion('scope', [
    z.object({
      scope: z.literal('device'),
      id: text,
      kind: z.enum(['disk', 'interface', 'graphics']),
      change: z.enum(['added', 'removed', 'changed']),
      fields: listOf(text),
      beyondFields: z.boolean(),
    }),
    z.object({ scope: z.literal('setting'), name: text }),
  ]),
);

export const discardDifferences = schemaOf<DiscardDifferences>()(
  z.object({ revision: text, differences: listOf(definitionDifference) }),
);

export const blockJob = schemaOf<BlockJob>()(
  z.object({
    kind: z.enum([
      'pull',
      'copy',
      'commit',
      'active-commit',
      'backup',
      'unknown',
    ]),
    current: z.number(),
    end: z.number(),
    bandwidthMiBs: z.number(),
    ready: z.boolean(),
  }),
);

const backingImage = schemaOf<BackingImage>()(
  z.object({ index: maybeNumber, source: diskSource, format: maybeText }),
);

export const storageDisk = schemaOf<MachineStorageDisk>()(
  z.object({
    target: text,
    device: diskDevice,
    bus: maybeText,
    source: diskSource.nullable(),
    format: maybeText,
    readonly: z.boolean(),
    capacityBytes: maybeNumber,
    allocationBytes: maybeNumber,
    physicalBytes: maybeNumber,
    backingChain: listOf(backingImage),
    job: blockJob.nullable(),
  }),
);

export const jobStats = schemaOf<MachineJobStats>()(
  z.object({
    type: z.enum([
      'none',
      'bounded',
      'unbounded',
      'completed',
      'failed',
      'cancelled',
    ]),
    operation: z.enum([
      'unknown',
      'start',
      'save',
      'restore',
      'migration-in',
      'migration-out',
      'snapshot',
      'snapshot-revert',
      'dump',
      'backup',
      'snapshot-delete',
    ]),
    timeElapsedMs: maybeNumber,
    timeRemainingMs: maybeNumber,
    dataTotalBytes: maybeNumber,
    dataProcessedBytes: maybeNumber,
    dataRemainingBytes: maybeNumber,
    memoryTotalBytes: maybeNumber,
    memoryProcessedBytes: maybeNumber,
    memoryRemainingBytes: maybeNumber,
    diskTotalBytes: maybeNumber,
    diskProcessedBytes: maybeNumber,
    diskRemainingBytes: maybeNumber,
  }),
);

export const checkpoint = schemaOf<MachineCheckpoint>()(
  z.object({
    name: text,
    description: maybeText,
    createdAtMs: maybeNumber,
    parent: maybeText,
    disks: listOf(z.object({ target: text, bitmap: maybeText })),
  }),
);

export const machineBackup = schemaOf<MachineBackup>()(
  z.object({
    mode: z.enum(['push', 'pull', 'unknown']),
    incremental: maybeText,
    disks: listOf(
      z.object({
        target: text,
        included: z.boolean(),
        destination: maybeText,
        format: maybeText,
      }),
    ),
  }),
);

/** A value of the running machine and of its stored definition. */
const pairOf = <Value extends z.ZodType>(value: Value) =>
  z.object({ live: value.nullable(), config: value.nullable() });

const numbers = listOf(z.number());

const keysOf = <Key extends string>(record: Readonly<Record<Key, unknown>>) =>
  Object.keys(record) as Key[];

const tuningHost = schemaOf<HostTuningFacts>()(
  z.object({
    cpuCount: z.number(),
    onlineCpus: numbers,
    numaCells: listOf(z.object({ cell: z.number(), freeBytes: z.number() })),
    hugePages: listOf(
      z.object({ sizeKib: z.number(), freePages: z.number() }),
    ).nullable(),
  }),
);

const schedulerParameters = schemaOf<SchedulerParameters>()(
  z.object(optionalProperties(keysOf(schedulerFields), z.number())),
);

const scheduler = schemaOf<MachineScheduler>()(
  z.object({ type: text, parameters: pairOf(schedulerParameters) }),
);

const memoryLimits = schemaOf<MemoryLimits>()(
  z.object(
    optionalProperties(keysOf(memoryLimitFields), z.number().nullable()),
  ),
);

const numaTuning = schemaOf<NumaTuning>()(
  z.object({
    mode: z
      .enum(['strict', 'preferred', 'interleave', 'restrictive'])
      .nullable(),
    nodeset: numbers.nullable(),
  }),
);

const bandwidthLimits = schemaOf<BandwidthLimits>()(
  z.object({
    average: z.number(),
    peak: z.number(),
    burst: z.number(),
    floor: z.number().optional(),
  }),
);

const interfaceBandwidth = schemaOf<InterfaceBandwidth>()(
  z.object({
    inbound: bandwidthLimits.nullable(),
    outbound: bandwidthLimits.nullable(),
  }),
);

const blockIoTune = schemaOf<BlockIoTune>()(
  z.object({
    limits: z.object(
      optionalProperties(keysOf(blockIoLimitFields), z.number()),
    ),
    groupName: maybeText,
  }),
);

const lifecycleAction = schemaOf<LifecycleAction>()(
  z.enum([
    'destroy',
    'restart',
    'rename-restart',
    'preserve',
    'coredump-destroy',
    'coredump-restart',
  ]),
).nullable();

const lifecycleActions = schemaOf<LifecycleActions>()(
  z.object({
    onPoweroff: lifecycleAction,
    onReboot: lifecycleAction,
    onCrash: lifecycleAction,
    onLockfailure: z
      .enum(['poweroff', 'restart', 'pause', 'ignore'])
      .nullable(),
  }),
);

export const machineTuning = schemaOf<MachineTuning>()(
  z.object({
    running: z.boolean(),
    persistent: z.boolean(),
    host: tuningHost,
    vcpus: pairOf(z.object({ current: z.number(), maximum: z.number() })),
    vcpuPins: pairOf(listOf(z.object({ vcpu: z.number(), cpus: numbers }))),
    vcpuPlacement: listOf(
      z.object({
        vcpu: z.number(),
        state: z.enum(['offline', 'running', 'blocked', 'unknown']),
        cpu: maybeNumber,
        cpuTimeNs: z.number(),
      }),
    ).nullable(),
    emulatorPin: pairOf(numbers),
    iothreads: pairOf(listOf(z.object({ id: z.number(), cpus: numbers }))),
    scheduler: scheduler.nullable(),
    memoryLimits: pairOf(memoryLimits),
    balloon: pairOf(
      z.object({ currentKib: z.number(), maximumKib: z.number() }),
    ),
    memoryStatsPeriod: pairOf(z.number()),
    numa: pairOf(numaTuning),
    interfaces: listOf(
      z.object({
        mac: text,
        target: maybeText,
        bandwidth: pairOf(interfaceBandwidth),
      }),
    ),
    disks: listOf(
      z.object({ target: text, device: text, ioTune: pairOf(blockIoTune) }),
    ),
    lifecycle: pairOf(lifecycleActions),
  }),
);

export const networkDocuments = schemaOf<NetworkDocuments>()(
  z.object({
    name: text,
    active: z.boolean(),
    config: xml,
    live: xml.nullable(),
  }),
);

export const dhcpLease = schemaOf<NetworkDhcpLease>()(
  z.object({
    interfaceName: text,
    family: z.enum(['ipv4', 'ipv6']),
    ip: text,
    prefix: z.number(),
    mac: maybeText,
    hostname: maybeText,
    clientId: maybeText,
    expiresAt: maybeText,
  }),
);

export const hostInfo = schemaOf<HostInfo>()(
  z.object({
    hostname: text,
    libvirtVersion: text,
    qemuVersion: text,
    kvm: z.boolean(),
  }),
);

export const safeReason = schemaOf<SafeReason>()(
  z.object({
    code: schemaOf<HostReasonCode>()(
      z.enum([
        'socket-missing',
        'permission-denied',
        'connection-refused',
        'connect-timeout',
        'connection-lost',
        'authentication-failed',
        'version-unsupported',
        'protocol-error',
        'agent-disconnected',
        'agent-incompatible',
        'agent-link-unavailable',
        'host-key-changed',
        'key_unavailable',
        'unknown',
      ]),
    ),
    message: text,
  }),
);
