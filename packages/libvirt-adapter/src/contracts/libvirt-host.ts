/** Rebroid's host record id. The local host is always `local`. */
export type HostId = string;

export type HostKind = 'local' | 'agent' | 'ssh';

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
  | 'agent-disconnected'
  | 'agent-incompatible'
  | 'agent-link-unavailable'
  | 'host-key-changed'
  | 'key_unavailable'
  | 'unknown';

/** A reason that never carries paths, addresses or raw libvirt output. */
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
      state:
        | 'not-enrolled'
        | 'connecting'
        | 'unreachable'
        | 'unsupported'
        | 'host-key-changed';
      since: Date;
      reason?: SafeReason;
    }
  | { state: 'connected'; since: Date; info: HostInfo };

/** The agent a host is reached through, while it is linked. */
export interface HostAgentSummary {
  version: string;
  /** Where the connection comes from, as the orchestrator sees it. */
  address: string;
  /** The last other agent refused because this one is connected. */
  duplicate: { at: Date; address: string } | null;
  /** The names of what the agent serves. */
  services?: readonly string[];
  /** What its version means for this Rebroid. */
  compatibility?: {
    standing: 'current' | 'behind' | 'too-old' | 'newer';
    supportedFrom: string;
    /** The operations this Rebroid asks for and the agent does not have. */
    missing: readonly string[];
  };
}

/** A command for a new agent that none has taken the host over with. */
export interface HostOpenEnrolment {
  /** The last agent that used the command and did not get the host. */
  refusal: {
    reason: 'incompatible' | 'not-ready' | 'other-host';
    at: Date;
    address: string;
  } | null;
}

/** How a host is reached over SSH. Never the private key. */
export interface HostSshSummary {
  address: string;
  port: number;
  username: string;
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
  /** The key of the colour that tells the host apart. */
  color?: string;
  kind: HostKind;
  enabled: boolean;
  /** False when an administrator turned the virtual machines of an agent off. */
  virtualMachines?: boolean;
  /** False when an administrator turned the Docker of an agent off. */
  docker?: boolean;
  /** True when an administrator lets remote desktops connect from the host of an agent. */
  remoteDesktops?: boolean;
  /** Null while no agent is linked, and always for a host of another kind. */
  agent: HostAgentSummary | null;
  /** Null while no command waits for its agent. */
  openEnrolment: HostOpenEnrolment | null;
  /** Null for a host of another kind. */
  ssh: HostSshSummary | null;
  state: HostState;
}
