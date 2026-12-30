import type { HostId, MachineRef } from './libvirt-host';
import type { ImportPlan, ImportRequest } from './libvirt-machine-import';

/** Injection token for the provisioning port. */
export const LIBVIRT_MACHINE_PROVISIONING = Symbol(
  'LIBVIRT_MACHINE_PROVISIONING',
);

/** A libvirt domain name Rebroid creates: a letter or digit first, then letters, digits, `.`, `_` and `-`, at most 64 characters. */
export const MACHINE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export type BlueprintFirmware = 'bios' | 'uefi' | 'uefi-secure';
export type BlueprintDiskBus = 'virtio' | 'sata' | 'scsi';
export type BlueprintNicModel = 'virtio' | 'e1000e' | 'rtl8139';
export type BlueprintVideo = 'virtio' | 'qxl' | 'vga' | 'bochs';
export type BlueprintCpuMode = 'host-passthrough' | 'host-model';
export type BlueprintDiskFormat = 'qcow2' | 'raw';

/** A volume is named by its pool's UUID and its name. */
export interface BlueprintVolumeRef {
  poolUuid: string;
  volume: string;
}

/**
 * Where a disk's data comes from. `new` creates an empty volume; `clone`
 * creates a volume from another one, either as a full copy or as a thin
 * qcow2 overlay that reads unchanged blocks from it (`linked`); `existing`
 * uses a volume as it is.
 */
type BlueprintDiskSource =
  | {
      kind: 'new';
      poolUuid: string;
      volume: string;
      sizeBytes: number;
      format: BlueprintDiskFormat;
    }
  | {
      kind: 'clone';
      poolUuid: string;
      volume: string;
      from: BlueprintVolumeRef;
      mode: 'copy' | 'linked';
      /** Grows the copy to this size; null keeps the source's size. */
      sizeBytes: number | null;
    }
  | { kind: 'existing'; poolUuid: string; volume: string };

export type BlueprintNetwork = {
  kind: 'network' | 'bridge';
  name: string;
  /** The interface's MAC address; null lets libvirt pick one. */
  mac?: string | null;
};

/**
 * Everything a new machine is made of, with every choice already made. The
 * caller picks the defaults (from an OS preset or a template); the adapter
 * only turns them into domain XML and volumes.
 */
export interface MachineBlueprint {
  name: string;
  /** Chosen by the caller, so the machine can be named in the activity log before libvirt defines it. */
  uuid: string;
  /** libosinfo's id of the guest system, written to the domain's metadata. */
  osId: string | null;
  vcpus: number;
  memoryMib: number;
  firmware: BlueprintFirmware;
  tpm: boolean;
  cpuMode: BlueprintCpuMode;
  /** `localtime` for Windows guests, which keep the hardware clock in local time. */
  clock: 'utc' | 'localtime';
  /** Hyper-V enlightenments, for Windows guests. */
  hyperv: boolean;
  diskBus: BlueprintDiskBus;
  /** The system disks, first one boots first. */
  disks: BlueprintDiskSource[];
  /** An installation image in a CD drive, booted before the disks. */
  cdrom: BlueprintVolumeRef | null;
  network: BlueprintNetwork | null;
  nicModel: BlueprintNicModel;
  video: BlueprintVideo;
  sound: boolean;
  /** Adds the channel the QEMU guest agent talks on. */
  guestAgent: boolean;
}

const CREATE_DEADLINE_MS = 2 * 60 * 1000;
const COPY_DEADLINE_MS = 2 * 60 * 60 * 1000;

/** Whether `create` copies a disk, which can take much longer than the rest. */
export const copiesDisk = (blueprint: MachineBlueprint): boolean =>
  blueprint.disks.some((disk) => disk.kind === 'clone' && disk.mode === 'copy');

/** How long `create` may take. */
export const createDeadlineMs = (blueprint: MachineBlueprint): number =>
  copiesDisk(blueprint) ? COPY_DEADLINE_MS : CREATE_DEADLINE_MS;

/** What a host can give a new machine, read from its capabilities. */
export interface ProvisioningCapabilities {
  arch: string;
  /** The machine type new machines get, such as `pc-q35-9.0`; null when the host reports none. */
  machineType: string | null;
  /** `kvm`, or `qemu` when the host has no hardware acceleration. */
  virtType: 'kvm' | 'qemu';
  cpuCount: number;
  memoryMib: number;
  maxVcpus: number | null;
  firmware: { uefi: boolean; secureBoot: boolean };
  tpm: boolean;
  diskBuses: BlueprintDiskBus[];
  videoModels: BlueprintVideo[];
  cpuModes: BlueprintCpuMode[];
  /** Whether the host offers an emulated sound card. */
  sound: boolean;
}

/** A disk of a machine that is being removed, and what holds its data. */
export interface RemovalDisk {
  target: string;
  device: 'disk' | 'cdrom' | 'floppy' | 'lun';
  /** The volume, when the disk's source is one a storage pool knows. */
  volume: {
    poolUuid: string;
    poolName: string;
    name: string;
    capacityBytes: number;
    path: string;
  } | null;
  /** The source path or `pool/volume`, for showing. */
  source: string | null;
}

/** What removing a machine did to its volumes. */
export interface RemovalReport {
  deleted: BlueprintVolumeRef[];
  /** Volumes asked for that could not be deleted, with libvirt's reason. */
  failed: (BlueprintVolumeRef & { reason: string })[];
}

/**
 * Creates and removes machines. Every method fails with a
 * `LibvirtAdapterError`: `NotFound` for an unknown host, machine, pool or
 * volume, `InvalidState` for a name in use or a machine that is not shut off,
 * `Unsupported` for a blueprint the host cannot run, and `HostUnavailable`,
 * `ConnectionLost` or `Timeout` when the host cannot be reached.
 */
export interface LibvirtMachineProvisioningPort {
  /** What the host offers new machines. */
  capabilities(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<ProvisioningCapabilities>;
  /** The domain XML a blueprint becomes, as `create` would define it. */
  domainXml(
    hostId: HostId,
    blueprint: MachineBlueprint,
    signal?: AbortSignal,
  ): Promise<string>;
  /**
   * Creates the blueprint's volumes, then defines the domain from `xml` when
   * given (an administrator's edit of `domainXml`, which gets the blueprint's
   * UUID and must keep its name) or from the blueprint.
   * Volumes it created are deleted again when a later step fails. A copy of
   * a large volume can take minutes; `signal` only stops the wait.
   */
  create(
    hostId: HostId,
    blueprint: MachineBlueprint,
    xml: string | null,
    signal?: AbortSignal,
  ): Promise<{ uuid: string }>;
  /**
   * What a domain XML from elsewhere becomes on this host, and what of it is
   * not there or reaches out of the machine. Fails with `import_unreadable`
   * or `import_foreign` for a file that cannot be a machine here.
   */
  planImport(
    hostId: HostId,
    request: ImportRequest,
    signal?: AbortSignal,
  ): Promise<ImportPlan>;
  /**
   * Makes the plan again and defines its machine. No volume is made or copied,
   * so a machine can be defined whose disks are missing. `machine_exists` when
   * the name or the UUID is taken: libvirt would change the machine that has
   * the UUID. `import_refused` when libvirt refuses the definition.
   */
  importMachine(
    hostId: HostId,
    request: ImportRequest,
    signal?: AbortSignal,
  ): Promise<{ uuid: string }>;
  /** The machine's disks and the volumes behind them, for choosing what to delete. */
  removalDisks(ref: MachineRef, signal?: AbortSignal): Promise<RemovalDisk[]>;
  /**
   * Removes a shut-off machine's definition with its snapshot and checkpoint
   * metadata and its managed save image, then deletes `volumes`. NVRAM and
   * TPM state go with the machine when `volumes` is not empty and stay
   * otherwise. `forceOff` stops a running machine first.
   */
  remove(
    ref: MachineRef,
    options: { volumes: BlueprintVolumeRef[]; forceOff: boolean },
    signal?: AbortSignal,
  ): Promise<RemovalReport>;
}
