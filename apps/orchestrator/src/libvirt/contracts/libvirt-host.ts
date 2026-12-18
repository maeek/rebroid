/** Rebroid's host record id. The local host is always `local`. */
export type HostId = string;

export type HostKind = 'local' | 'ssh';

/** What a host id looks like: Rebroid's generated ids and `local`. */
const hostIdPattern = /^[A-Za-z0-9_-]{1,80}$/;

/** A libvirt machine UUID in its canonical text form, in either case. */
const machineUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isHostId = (value: unknown): value is HostId =>
  typeof value === 'string' && hostIdPattern.test(value);

export const isMachineUuid = (value: unknown): value is string =>
  typeof value === 'string' && machineUuidPattern.test(value);

/**
 * A machine is identified by its host and its libvirt UUID.
 * @public
 */
export interface MachineRef {
  hostId: HostId;
  uuid: string;
}

/** Why a host is not connected. Every reason has a fixed, safe message. */
export type HostReasonCode =
  | 'socket-missing'
  | 'permission-denied'
  | 'connection-refused'
  | 'connect-timeout'
  | 'connection-lost'
  | 'authentication-failed'
  | 'version-unsupported'
  | 'protocol-error'
  | 'host-key-changed'
  | 'key_unavailable'
  | 'unknown';

/** A reason that never carries paths, addresses or raw libvirt and SSH output. */
export interface SafeReason {
  code: HostReasonCode;
  message: string;
}

export interface HostInfo {
  hostname: string;
  /** For example `12.10.0`. */
  libvirtVersion: string;
  /** The hypervisor version libvirt reports, for example `9.2.0`. */
  qemuVersion: string;
  /** Whether the host offers KVM acceleration. */
  kvm: boolean;
}

export type HostState =
  | { state: 'disabled' }
  | {
      state: 'connecting' | 'unreachable' | 'unsupported' | 'host-key-changed';
      since: Date;
      reason?: SafeReason;
    }
  | { state: 'connected'; since: Date; info: HostInfo };

/** What an admin sees of a remote host's record. Never the private key. */
export interface RemoteHostDetails {
  address: string;
  port: number;
  username: string;
  enabled: boolean;
  poolSize: number;
  /** `SHA256:...` of the pinned host key, or null before the first connect pins one. */
  pinnedFingerprint: string | null;
  /** The key the host presented while its state is `host-key-changed`, for the admin to confirm. */
  presentedFingerprint: string | null;
  /** True once the host has connected with its key; the key is then never returned again. */
  keyAuthorized: boolean;
}

export interface HostSummary {
  id: HostId;
  name: string;
  kind: HostKind;
  state: HostState;
  /** Present on remote (`ssh`) hosts only. */
  remote?: RemoteHostDetails;
}
