/** Rebroid's host record id. The local host is always `local`. */
export type HostId = string;

export type HostKind = 'local' | 'ssh';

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

export interface HostSummary {
  id: HostId;
  name: string;
  kind: HostKind;
  state: HostState;
}
