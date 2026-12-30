import type {
  DiskDevice,
  MachineFirmware,
  NetworkAttachment,
} from './libvirt-machine';

/** How long `importMachine` may take. It looks up every disk and device of the file first. */
export const IMPORT_DEADLINE_MS = 60_000;

/** What a file names as its machine, before any host is asked. */
export interface ImportFile {
  name: string | null;
  uuid: string | null;
  /** The MAC addresses of its network cards, in lower case. */
  macs: string[];
}

/** A machine to define from a domain XML that came from elsewhere. */
export interface ImportRequest {
  /** The file as it was read, or as an administrator edited it. */
  xml: string;
  /** What libvirt calls the machine. It replaces the name in the file. */
  name: string;
  /** The UUID of the machine: the one in the file, or a new one when that is taken. */
  uuid: string;
  /** Addresses of the file that another machine has. Their cards get new ones from libvirt. */
  replaceMacs: string[];
}

/**
 * Whether the host has what a disk or a card names. `unchecked` is what libvirt cannot
 * say, such as a file outside its storage pools.
 */
export type ImportPresence = 'found' | 'missing' | 'unchecked';

export interface ImportDisk {
  target: string;
  device: DiskDevice;
  /** The path or `pool/volume`; null for an empty drive. */
  source: string | null;
  presence: ImportPresence;
  /** The volume behind the source, when a pool has it. */
  volume: { pool: string; name: string; path: string } | null;
}

export interface ImportInterface {
  /** Null when libvirt picks one. */
  mac: string | null;
  model: string | null;
  attachment: NetworkAttachment;
  presence: ImportPresence;
}

/**
 * How a part of the file reaches out of its machine:
 * `qemu_arguments`: arguments or settings for QEMU itself.
 * `host_device`: a device of the host that the machine takes over.
 * `shared_folder`: a directory of the host.
 * `host_file`: a file or device node of the host outside its storage pools.
 * `disk_chain`: a disk image that names a file outside the pools, or that cannot be checked for one.
 * `network_disk`: a disk on another server.
 * `script`: a program that the host runs.
 * `host_channel`: a port of the guest connected to a socket, a file or an address.
 * `network_listen`: a screen that other computers can connect to.
 * `unconfined`: the machine runs without the host's security labels.
 * `other`: a part that Rebroid does not know.
 */
export type ImportReachKind =
  | 'qemu_arguments'
  | 'host_device'
  | 'shared_folder'
  | 'host_file'
  | 'disk_chain'
  | 'network_disk'
  | 'script'
  | 'host_channel'
  | 'network_listen'
  | 'unconfined'
  | 'other';

export interface ImportReach {
  kind: ImportReachKind;
  /** Where it is in the file, such as `devices/filesystem`. */
  part: string;
  /** What it names: a path, an address, the arguments. */
  value: string | null;
  /** For a `host_device`: what this host has there. */
  device: { presence: ImportPresence; name: string | null } | null;
}

/** What was changed so that libvirt on this host takes the definition. */
export type ImportChangeCode =
  | 'uuid'
  | 'mac'
  | 'emulator'
  | 'machine_type'
  | 'loader'
  | 'nvram'
  | 'video'
  | 'spice'
  | 'accelerator'
  | 'console';

export interface ImportChange {
  code: ImportChangeCode;
  from: string | null;
  to: string | null;
}

/** What is kept but may not work here. */
export type ImportWarningCode =
  | 'tpm_state'
  | 'cpu_mode'
  | 'cpu_model'
  | 'vcpus'
  | 'memory'
  | 'machine_type'
  | 'uefi'
  | 'secure_boot'
  | 'no_kvm';

export interface ImportWarning {
  code: ImportWarningCode;
  /** What the file asks for. Memory is in bytes. */
  value: string | null;
  /** The most this host has of it. */
  limit: string | null;
}

/** The machine a file becomes on one host. */
export interface ImportPlan {
  /** What libvirt is asked to define. */
  xml: string;
  arch: string;
  machineType: string | null;
  osId: string | null;
  vcpus: number | null;
  memoryBytes: number | null;
  firmware: MachineFirmware;
  tpm: boolean;
  disks: ImportDisk[];
  interfaces: ImportInterface[];
  reach: ImportReach[];
  changes: ImportChange[];
  warnings: ImportWarning[];
}
