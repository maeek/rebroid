import type { MachineRef } from './libvirt-host';
import type { DefinitionDeviceKind } from './libvirt-machine-definition';

/** One value that differs between what a machine runs with and its stored definition. */
export interface PendingFieldChange {
  /** A stable name for the value, such as `vcpus`, `model` or `source`. */
  name: string;
  /** What the running machine has; null when it has no such value. */
  running: string | null;
  /** What the machine gets at its next start; null when it loses the value. */
  next: string | null;
}

/**
 * One difference between the running machine and its stored definition. A
 * device keeps the id the hardware editor uses for it (`disk:<target>`,
 * `interface:<mac>`, `<kind>:<index>`); a machine setting has an id of its own
 * such as `setting:vcpus`.
 */
export type PendingChange =
  | {
      scope: 'device';
      id: string;
      kind: DefinitionDeviceKind;
      /** One line that names the device, as the stored or running side describes it. */
      summary: string;
      change: 'added' | 'removed' | 'changed';
      /** The changed typed fields; empty when only the XML says what changed. */
      fields: PendingFieldChange[];
    }
  | {
      scope: 'setting';
      id: string;
      /** The group the setting belongs to. */
      area: 'processor' | 'memory' | 'boot' | 'platform';
      change: 'changed';
      fields: PendingFieldChange[];
    };

/**
 * What a machine gets at its next start. `running` is false for a machine
 * that is not running: it has nothing pending, because the stored definition
 * is the one it starts with.
 */
export interface MachinePendingChanges {
  running: boolean;
  changes: PendingChange[];
  /**
   * The public XML the machine runs with (migratable: without values the
   * hypervisor fills in) and its stored definition; null when nothing waits
   * for a start.
   */
  xml: { running: string; next: string } | null;
}

/** Whether the host's hypervisor supports a value: `unknown` when it does not report it. */
export type SupportStatus = 'supported' | 'unsupported' | 'unknown';

/** One setting or device value of the machine, checked against the host's domain capabilities. */
export interface CompatibilityCheck {
  /** The device id as the hardware editor uses it, or `setting:<name>`. */
  subject: string;
  /** The capability path, such as `video.model.type` or `cpu.mode`. */
  path: string;
  value: string;
  status: SupportStatus;
}

/** One CPU mode of the hypervisor, with the CPU model it resolves to when the host names one. */
interface CompatibilityCpuMode {
  name: string;
  supported: boolean;
  /** For `host-model`: the CPU model it stands for on this host. */
  model: string | null;
}

/**
 * What the host's hypervisor supports for this machine's emulator,
 * architecture, machine type and virtualization type, and how the machine's
 * own settings compare. Schema validation and these checks cannot guarantee
 * that the machine starts.
 */
export interface MachineCompatibility {
  target: {
    emulator: string | null;
    arch: string | null;
    machine: string | null;
    virtType: string | null;
  };
  /** The highest vCPU count for this machine type; null when not reported. */
  maxVcpus: number | null;
  cpuModes: CompatibilityCpuMode[];
  /** Firmware the host can select automatically (`bios`, `efi`); empty when not reported. */
  firmware: string[];
  /** Whether the host offers a Secure Boot capable loader; null when not reported. */
  secureBoot: boolean | null;
  /** Optional platform features (`sev`, `sgx`, `vmcoreinfo`...) and whether the host supports them. */
  features: { name: string; status: SupportStatus }[];
  /** Device option values by capability path, as the hardware editor offers them. */
  options: Record<string, string[]>;
  checks: CompatibilityCheck[];
}

/** One of a machine's disks as the hypervisor sees it. */
export interface MachineDiskHealth {
  /** The device name in the guest, such as `vda`. */
  target: string;
  device: string;
  /** The size the guest sees, in bytes; null when the host could not read it. */
  capacityBytes: number | null;
  /** Bytes the image holds on the host. */
  allocationBytes: number | null;
  /** Bytes the image takes on the host's storage. */
  physicalBytes: number | null;
  /** The I/O error the hypervisor recorded for the disk since it started. */
  error: 'none' | 'unspecified' | 'no-space';
}

/** The guest's memory as its balloon driver reports it. Every value is null when the guest does not report it. */
export interface MachineMemoryHealth {
  actualBytes: number | null;
  availableBytes: number | null;
  unusedBytes: number | null;
  usableBytes: number | null;
  diskCachesBytes: number | null;
  swapInBytes: number | null;
  swapOutBytes: number | null;
  majorFaults: number | null;
  /** Resident memory of the hypervisor process on the host. */
  residentBytes: number | null;
  /** Milliseconds since the epoch when the guest last updated its figures. */
  updatedAtMs: number | null;
}

/** One message the hypervisor recorded for the machine. */
export interface MachineHealthMessage {
  kind: 'tainting' | 'deprecation' | 'io-error';
  text: string;
}

/** What a running machine's hypervisor reports about its disks, memory and warnings. */
export interface MachineHealth {
  running: boolean;
  disks: MachineDiskHealth[];
  /** Null for a machine that is not running. */
  memory: MachineMemoryHealth | null;
  messages: MachineHealthMessage[];
  /** Pending changes the stored definition holds for the next start. */
  pendingChanges: number;
}

/** Where a guest interface address came from. */
export type GuestAddressSource = 'agent' | 'lease' | 'arp';

interface GuestAddress {
  address: string;
  prefix: number;
  family: 'ipv4' | 'ipv6';
}

export interface GuestInterface {
  name: string;
  mac: string | null;
  addresses: GuestAddress[];
}

/** One way of finding guest addresses and what it found. */
export interface GuestAddressReport {
  source: GuestAddressSource;
  status: 'ok' | 'unavailable';
  interfaces: GuestInterface[];
}

export interface GuestFilesystem {
  mountpoint: string;
  name: string;
  type: string;
  totalBytes: number | null;
  usedBytes: number | null;
  /** The machine's disk targets this filesystem lives on, when the agent names them. */
  disks: string[];
}

/**
 * What the guest agent says about the guest, read on demand. `agent` is
 * `unavailable` when the agent does not answer; then only the addresses from
 * DHCP leases and the host's neighbor table may be known.
 */
export interface MachineGuestInfo {
  running: boolean;
  agent: 'connected' | 'unavailable';
  hostname: string | null;
  os: {
    id: string | null;
    name: string | null;
    version: string | null;
    kernel: string | null;
    machine: string | null;
  } | null;
  timezone: string | null;
  filesystems: GuestFilesystem[];
  addresses: GuestAddressReport[];
  readAtMs: number;
}

export const LIBVIRT_MACHINE_INSIGHTS = Symbol('LIBVIRT_MACHINE_INSIGHTS');

/**
 * Read-only views of a machine beyond its inventory facts. Every method fails
 * with a `LibvirtAdapterError` like the definition port: `NotFound` for an
 * unknown host or machine, `HostUnavailable`, `ConnectionLost` or `Timeout`
 * when the host cannot be reached.
 */
export interface LibvirtMachineInsightsPort {
  /** Compares the running machine with its stored definition. */
  pendingChanges(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachinePendingChanges>;
  /** Checks the stored definition against the host's domain capabilities. */
  compatibility(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineCompatibility>;
  health(ref: MachineRef, signal?: AbortSignal): Promise<MachineHealth>;
  /** Asks the guest agent; slower than the other reads, so only on demand. */
  guest(ref: MachineRef, signal?: AbortSignal): Promise<MachineGuestInfo>;
}
