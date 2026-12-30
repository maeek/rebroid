import { schemaOf } from '@rebroid/agent-protocol';
import { z } from 'zod';
import type { HostId, MachineRef } from '../contracts/libvirt-host';
import {
  definitionDeviceKinds,
  type DefinitionDeviceOperation,
  type MachineDefinitionChange,
} from '../contracts/libvirt-machine-definition';
import type {
  BlueprintVolumeRef,
  MachineBlueprint,
} from '../contracts/libvirt-machine-provisioning';
import type { ImportRequest } from '../contracts/libvirt-machine-import';
import type { SnapshotRequest } from '../contracts/libvirt-machine-snapshots';
import type {
  BackupRequest,
  BlockJobRequest,
  CheckpointDeleteScope,
  CheckpointRequest,
  MediaChange,
} from '../contracts/libvirt-machine-storage';
import type {
  BandwidthLimits,
  BlockIoTuneChange,
  InterfaceBandwidthChange,
  LifecycleAction,
  LifecycleEvent,
  MemoryLimits,
  NumaTuningChange,
  SchedulerParameters,
  TuningScope,
} from '../contracts/libvirt-machine-tuning';
import type { NetworkDefinition } from '../contracts/libvirt-network';
import type { NetworkLiveUpdate } from '../contracts/libvirt-network-config';
import type {
  StoragePoolCreateSpec,
  StorageVolumeRef,
  VolumeUploadSpec,
} from '../contracts/libvirt-storage-pool-lifecycle.port';
import {
  blockIoLimitFields,
  memoryLimitFields,
  schedulerFields,
} from '../tuning/typed-params';
import { optionalProperties } from './schema-of';

// What an agent accepts from the orchestrator. These check type and size only.
// Names, UUIDs and ranges are the adapter's to refuse, because it says why.

export const MAX_XML_LENGTH = 2 * 1024 * 1024;

const list = <Item extends z.ZodType>(item: Item) => z.array(item).max(1_024);

export const text = z.string().max(4_096);
export const xml = z.string().max(MAX_XML_LENGTH);
export const number = z.number();
export const flag = z.boolean();
/** Checked in full here: the agent opens a connection with it. */
export const port = z.int().min(1).max(65_535);

export const hostId: z.ZodType<HostId> = z.string().max(4_096);
export const ref = schemaOf<MachineRef>()(
  z.strictObject({ hostId, uuid: text }),
);
export const volumeRef = schemaOf<StorageVolumeRef>()(
  z.strictObject({ hostId, uuid: text, name: text }),
);

export const mediaChange = schemaOf<MediaChange>()(
  z.strictObject({
    target: text.nullable(),
    volume: z.strictObject({ poolUuid: text, volume: text }).nullable(),
  }),
);

const deviceKind = z.enum(definitionDeviceKinds);
const deviceFields = z.record(text, z.unknown());

const deviceOperation = schemaOf<DefinitionDeviceOperation>()(
  z.discriminatedUnion('op', [
    z.strictObject({
      op: z.literal('add'),
      clientId: text.optional(),
      kind: deviceKind,
      fields: deviceFields.optional(),
      xml: xml.optional(),
    }),
    z.strictObject({
      op: z.literal('update'),
      id: text,
      fields: deviceFields.optional(),
      xml: xml.optional(),
    }),
    z.strictObject({ op: z.literal('remove'), id: text }),
  ]),
);

export const definitionChange = schemaOf<MachineDefinitionChange>()(
  z.strictObject({
    // A boot order names every device, so it can be longer than other text.
    tuning: z.record(text, z.string().max(16_384)).optional(),
    expectedRevision: text,
    domainXml: xml.optional(),
    resources: z
      .strictObject({ vcpus: z.number(), memoryMiB: z.number() })
      .optional(),
    devices: list(deviceOperation),
  }),
);

const blueprintVolume = schemaOf<BlueprintVolumeRef>()(
  z.strictObject({ poolUuid: text, volume: text }),
);

export const blueprint = schemaOf<MachineBlueprint>()(
  z.strictObject({
    name: text,
    uuid: text,
    osId: text.nullable(),
    vcpus: z.number(),
    memoryMib: z.number(),
    firmware: z.enum(['bios', 'uefi', 'uefi-secure']),
    tpm: z.boolean(),
    cpuMode: z.enum(['host-passthrough', 'host-model']),
    clock: z.enum(['utc', 'localtime']),
    hyperv: z.boolean(),
    diskBus: z.enum(['virtio', 'sata', 'scsi']),
    disks: list(
      z.discriminatedUnion('kind', [
        z.strictObject({
          kind: z.literal('new'),
          poolUuid: text,
          volume: text,
          sizeBytes: z.number(),
          format: z.enum(['qcow2', 'raw']),
        }),
        z.strictObject({
          kind: z.literal('clone'),
          poolUuid: text,
          volume: text,
          from: blueprintVolume,
          mode: z.enum(['copy', 'linked']),
          sizeBytes: z.number().nullable(),
        }),
        z.strictObject({
          kind: z.literal('existing'),
          poolUuid: text,
          volume: text,
        }),
      ]),
    ),
    cdrom: blueprintVolume.nullable(),
    network: z
      .strictObject({
        kind: z.enum(['network', 'bridge']),
        name: text,
        mac: text.nullable().optional(),
      })
      .nullable(),
    nicModel: z.enum(['virtio', 'e1000e', 'rtl8139']),
    video: z.enum(['virtio', 'qxl', 'vga', 'bochs']),
    sound: z.boolean(),
    guestAgent: z.boolean(),
  }),
);

export const importRequest = schemaOf<ImportRequest>()(
  z.strictObject({ xml, name: text, uuid: text, replaceMacs: list(text) }),
);

export const removal = schemaOf<{
  volumes: BlueprintVolumeRef[];
  forceOff: boolean;
}>()(z.strictObject({ volumes: list(blueprintVolume), forceOff: z.boolean() }));

export const snapshotRequest = schemaOf<SnapshotRequest>()(
  z.strictObject({ name: text, description: text.optional() }),
);

const bandwidthMiBs = z.number().optional();

export const blockJobRequest = schemaOf<BlockJobRequest>()(
  z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('pull'), bandwidthMiBs }),
    z.strictObject({
      kind: z.literal('rebase'),
      base: z.number().nullable(),
      bandwidthMiBs,
    }),
    z.strictObject({
      kind: z.literal('commit'),
      base: z.number(),
      top: z.number().optional(),
      active: z.boolean(),
      bandwidthMiBs,
    }),
    z.strictObject({
      kind: z.literal('copy'),
      destination: z.strictObject({
        type: z.literal('file'),
        path: text,
        format: z.enum(['qcow2', 'raw']),
      }),
      shallow: z.boolean(),
      reuseExternal: z.boolean(),
      bandwidthMiBs,
    }),
  ]),
);

export const jobStatsOptions = z
  .strictObject({ completed: z.boolean().optional() })
  .optional();

const includedDisks = list(
  z.strictObject({ target: text, include: z.boolean() }),
);

export const checkpointRequest = schemaOf<CheckpointRequest>()(
  z.strictObject({
    name: text,
    description: text.optional(),
    disks: includedDisks.optional(),
    quiesce: z.boolean().optional(),
  }),
);

export const checkpointDeleteOptions = z
  .strictObject({
    children: schemaOf<CheckpointDeleteScope>()(
      z.enum(['none', 'children', 'children-only']),
    ).optional(),
  })
  .optional();

export const backupRequest = schemaOf<BackupRequest>()(
  z.strictObject({
    disks: includedDisks,
    destinationDir: text,
    incrementalFrom: text.optional(),
    checkpointName: text.optional(),
    format: z.literal('qcow2'),
  }),
);

export const mountpoints = list(text).optional();

export const scope = schemaOf<TuningScope>()(
  z.enum(['live', 'config', 'both']),
);
const numbers = list(z.number());
/** Host CPUs. A host can have more than a list may otherwise hold. */
export const cpus = z.array(z.number()).max(4_096);

const keysOf = <Key extends string>(record: Readonly<Record<Key, unknown>>) =>
  Object.keys(record) as Key[];

export const schedulerParameters = schemaOf<SchedulerParameters>()(
  z.strictObject(optionalProperties(keysOf(schedulerFields), z.number())),
);

export const memoryLimits = schemaOf<MemoryLimits>()(
  z.strictObject(
    optionalProperties(keysOf(memoryLimitFields), z.number().nullable()),
  ),
);

export const numaTuningChange = schemaOf<NumaTuningChange>()(
  z.strictObject({
    mode: z
      .enum(['strict', 'preferred', 'interleave', 'restrictive'])
      .optional(),
    nodeset: numbers.optional(),
  }),
);

const bandwidthLimits = schemaOf<BandwidthLimits>()(
  z.strictObject({
    average: z.number(),
    peak: z.number(),
    burst: z.number(),
    floor: z.number().optional(),
  }),
);

export const interfaceBandwidthChange = schemaOf<InterfaceBandwidthChange>()(
  z.strictObject({
    inbound: bandwidthLimits.nullable().optional(),
    outbound: bandwidthLimits.nullable().optional(),
  }),
);

export const blockIoTuneChange = schemaOf<BlockIoTuneChange>()(
  z.strictObject({
    limits: z
      .strictObject(optionalProperties(keysOf(blockIoLimitFields), z.number()))
      .optional(),
    groupName: text.optional(),
  }),
);

export const lifecycleEvent = schemaOf<LifecycleEvent>()(
  z.enum(['poweroff', 'reboot', 'crash']),
);
export const lifecycleAction = schemaOf<LifecycleAction>()(
  z.enum([
    'destroy',
    'restart',
    'rename-restart',
    'preserve',
    'coredump-destroy',
    'coredump-restart',
  ]),
);

export const liveUpdates = list(
  schemaOf<NetworkLiveUpdate>()(
    z.strictObject({
      command: z.enum(['add', 'delete', 'modify']),
      section: z.enum(['dhcp-host', 'dhcp-range', 'dns-host', 'portgroup']),
      parentIndex: z.number(),
      xml,
    }),
  ),
);

export const networkDefinition = schemaOf<NetworkDefinition>()(
  z.strictObject({
    name: text,
    forward: z.enum(['nat', 'isolated']),
    bridge: text.nullable(),
    ipv4: z.strictObject({
      address: text,
      prefix: z.number(),
      dhcp: z.strictObject({ start: text, end: text }).nullable(),
    }),
  }),
);

export const poolSpec = schemaOf<StoragePoolCreateSpec>()(
  z.strictObject({
    name: text,
    type: z.literal('dir'),
    path: text,
    autostart: z.boolean(),
    start: z.boolean(),
  }),
);

export const volumeSpec = schemaOf<VolumeUploadSpec>()(
  z.strictObject({ name: text, sizeBytes: z.number() }),
);
