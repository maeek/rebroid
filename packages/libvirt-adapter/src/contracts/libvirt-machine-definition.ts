import type { MachineRef } from './libvirt-host';

/** The device kinds a machine's definition can be edited for. */
const fieldKinds = ['disk', 'interface', 'graphics'] as const;
export type FieldDeviceKind = (typeof fieldKinds)[number];
export const definitionDeviceKinds = [
  ...fieldKinds,
  'controller',
  'filesystem',
  'input',
  'sound',
  'serial',
  'parallel',
  'console',
  'channel',
  'hostdev',
  'video',
  'watchdog',
  'smartcard',
  'redirdev',
  'tpm',
  'rng',
  'panic',
  'vsock',
  'audio',
  'hub',
  'redirfilter',
  'shmem',
  'memory',
  'crypto',
  'memballoon',
  'nvram',
  'iommu',
  'pstore',
  'lease',
] as const;
export const supportsDeviceFields = (
  kind: DefinitionDeviceKind,
): kind is FieldDeviceKind => fieldKinds.some((value) => value === kind);

export type DefinitionDeviceKind = (typeof definitionDeviceKinds)[number];

/** One typed field of a device. Which fields a kind has is the adapter's policy. */
export type DefinitionFieldValue = string | number | boolean | null;

export type DefinitionFields = Record<string, DefinitionFieldValue>;

/** A device of the stored definition, without secrets. */
export interface DefinitionDevice {
  /** Stable while the device keeps its identity: `disk:<target>`, `interface:<mac>` or `<kind>:<index>`. */
  id: string;
  kind: DefinitionDeviceKind;
  /** One line that names the device. */
  summary: string;
  fields: DefinitionFields;
  /** The device's own XML fragment, never carrying a console password. */
  xml: string;
}

/** A machine's stored definition as the editor sees it. */
export interface MachineDefinition {
  tuning?: Record<string, string>;
  /** A hash of the stored definition: changes when anything in it changes. */
  revision: string;
  vcpus: number | null;
  memoryMiB: number | null;
  devices: DefinitionDevice[];
  /** A transient machine has no stored definition to edit. */
  persistent: boolean;
  running: boolean;
}

/** One change to one device, against the devices the caller read. */
export type DefinitionDeviceOperation =
  | {
      op: 'add';
      /** Names the draft in `errors`; the added device gets its own id. */
      clientId?: string;
      kind: DefinitionDeviceKind;
      fields?: Record<string, unknown>;
      xml?: string;
    }
  | {
      op: 'update';
      id: string;
      fields?: Record<string, unknown>;
      xml?: string;
    }
  | { op: 'remove'; id: string };

export interface MachineDefinitionChange {
  tuning?: Record<string, string>;
  expectedRevision: string;
  domainXml?: string;
  resources?: { vcpus: number; memoryMiB: number };
  devices: DefinitionDeviceOperation[];
}

/** Why a part of a change was refused. */
/**
 * A disk's I/O limits as device fields: bytes or operations per second, null
 * for no limit. A total limit excludes the read and write limits of the same
 * measure.
 */
export const diskLimitFields = [
  'totalBytesSec',
  'readBytesSec',
  'writeBytesSec',
  'totalIopsSec',
  'readIopsSec',
  'writeIopsSec',
] as const;

export type DiskLimitField = (typeof diskLimitFields)[number];

export type DefinitionErrorCode =
  | 'required'
  | 'invalid'
  | 'duplicate'
  | 'immutable'
  | 'unsupported'
  | 'not_found'
  | 'limit'
  | 'xml_invalid'
  | 'kind_changed'
  | 'id_changed'
  | 'rejected';

/**
 * One refused part of a change. `deviceId` is the id of an existing device,
 * the `clientId` of an added one (`new:<index>` without one) and null for the
 * resources (`field` is then `vcpus` or `memoryMiB`) or the whole change.
 */
export interface DefinitionError {
  deviceId: string | null;
  field: string | null;
  code: DefinitionErrorCode;
}

/**
 * `next-start`: the machine runs, so it keeps its running definition until its
 * next start. `already`: the machine is shut off (or nothing changed) and the
 * stored definition is the one it has.
 */
export type DefinitionAppliesAt = 'next-start' | 'already';

export type MachineDefinitionOutcome =
  | {
      status: 'applied';
      definition: MachineDefinition;
      appliesAt: DefinitionAppliesAt;
    }
  | { status: 'invalid'; errors: DefinitionError[] }
  | { status: 'stale' };

/** Injection token for the machine definition port. */
export const LIBVIRT_MACHINE_DEFINITION = Symbol('LIBVIRT_MACHINE_DEFINITION');

/**
 * Reads and edits a machine's stored definition. Both methods fail with a
 * `LibvirtAdapterError`: `NotFound` for an unknown host or machine and
 * `HostUnavailable`, `ConnectionLost` or `Timeout` when the host cannot be
 * reached; `apply` also fails `Unsupported` for a transient machine. A change
 * the hypervisor refuses is an `invalid` outcome with the code `rejected`, never a
 * raw error.
 */
export interface LibvirtMachineDefinitionPort {
  hostDevices(ref: MachineRef, signal?: AbortSignal): Promise<HostDevice[]>;
  read(ref: MachineRef, signal?: AbortSignal): Promise<MachineDefinition>;
  preview(
    ref: MachineRef,
    change: MachineDefinitionChange,
    signal?: AbortSignal,
  ): Promise<
    | { xml: string; definition: MachineDefinition }
    | { status: 'stale' }
    | { status: 'invalid'; errors: DefinitionError[] }
  >;
  /**
   * Validates the whole change against the current definition and redefines
   * the machine once, or changes nothing. `stale` when `expectedRevision` is
   * not the current revision. A running machine is never restarted.
   */
  apply(
    ref: MachineRef,
    change: MachineDefinitionChange,
    signal?: AbortSignal,
  ): Promise<MachineDefinitionOutcome>;
  /**
   * What `discardPending` would change in the stored definition, and the
   * revision that was compared. Everything counts except guest addresses,
   * controllers, plain input devices and what the hypervisor adds itself, so
   * it names more than the pending changes a person is shown. Empty for a
   * machine that is off.
   */
  discardDifferences(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<DiscardDifferences>;
  /**
   * Stores the configuration a running machine runs with as its definition,
   * so the changes waiting for its next start are dropped. `stale` when
   * `expectedRevision` is not the current revision. A machine that is off
   * has nothing waiting and is left as it is.
   */
  discardPending(
    ref: MachineRef,
    expectedRevision: string,
    signal?: AbortSignal,
  ): Promise<MachineDefinitionOutcome>;
}

/**
 * One part of a machine's stored definition that differs from another
 * definition that would replace it, such as a snapshot's. It names the part and
 * never says its values, which can be secret.
 */
export type DefinitionDifference =
  | {
      scope: 'device';
      /** The hardware editor's id: `disk:<target>`, `interface:<mac>` or `graphics:<index>`. */
      id: string;
      kind: FieldDeviceKind;
      /** What the replacement does: `added` brings back a device the stored definition no longer has. */
      change: 'added' | 'removed' | 'changed';
      /** The typed fields that differ on a changed device. */
      fields: string[];
      /** Whether a changed device also differs in something no field shows. */
      beyondFields: boolean;
    }
  | {
      scope: 'setting';
      /** `vcpus` and `memoryMiB` for the amounts, or the name of the element that differs. */
      name: string;
    };

export interface DiscardDifferences {
  revision: string;
  differences: DefinitionDifference[];
}

export interface HostDevice {
  name: string;
  type: 'pci' | 'usb' | 'mdev';
  source: string;
}
