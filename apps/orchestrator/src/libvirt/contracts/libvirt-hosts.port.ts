import type {
  HostConsoleStatus,
  HostId,
  HostState,
  HostSummary,
} from '@rebroid/libvirt-adapter/contracts';
import type { SshHostInput, SshHostPublicKey } from './ssh-host';

/** Injection token for the hosts port. */
export const LIBVIRT_HOSTS = Symbol('LIBVIRT_HOSTS');

/** Two ways to start an agent: a `docker run` command and a Compose file. */
export interface AgentCommand {
  command: string;
  compose: string;
}

export interface AgentCommandOptions {
  /** Whether the agent gets the libvirt of the host. */
  virtualMachines: boolean;
  /** Whether the agent also serves the Docker engine of the host. Not stored: the connected agent says what it serves. */
  docker: boolean;
  /** Whether a firewall for container workspaces starts beside it. It takes Docker too. Not stored either. */
  containerWorkspaces: boolean;
}

/** What an administrator runs on a host to start its agent. It works once, until it expires. */
export interface HostEnrolment extends AgentCommand {
  expiresAt: Date;
}

/** Everything but the name, the colour and `enabled` belongs to an SSH host. */
export type HostUpdate = Partial<SshHostInput> & {
  color?: string;
  enabled?: boolean;
  /** Agent hosts only. */
  virtualMachines?: boolean;
  /** Agent hosts only. */
  docker?: boolean;
  /** Agent hosts only. */
  remoteDesktops?: boolean;
};

/**
 * What the domain and platform contributions know about libvirt hosts. The
 * operations on one host throw `LibvirtAdapterError`: `NotFound` for an
 * unknown host, `Unsupported` for a host of a kind that does not have the
 * operation. The local host can only get another name or colour: the deployment config decides
 * the rest of its record.
 */
export interface LibvirtHostsPort {
  /** Every host with its current state, from memory. Never touches a host. */
  list(): HostSummary[];
  /**
   * The hosts that the console shows: all of them, or only Rebroid's own while
   * the agents feature is off. What decides whether a host is gone uses `list`.
   */
  listShown(): HostSummary[];
  /** False while the orchestrator starts and has not read its hosts: `list` is empty then. */
  isLoaded(): boolean;
  /**
   * Notifies on every state change of any host, including a host turning
   * `disabled` when the feature is turned off. Returns a function that stops it.
   */
  subscribe(listener: (hostId: HostId, state: HostState) => void): () => void;
  /** What the console transport knows about the host, for health. Never throws; an unknown host reads as `n/a`. */
  consoleStatus(hostId: HostId): HostConsoleStatus;
  /** The command that starts an agent, with `<token>` for the token. Changes nothing. */
  agentCommand(options: AgentCommandOptions): AgentCommand;
  /**
   * Adds an agent host. `address` is where its agent reaches Rebroid. Without
   * virtual machines Rebroid does not look for them on the host either.
   */
  createAgentHost(
    input: { name: string; address: string } & AgentCommandOptions,
  ): Promise<{ host: HostSummary; enrolment: HostEnrolment }>;
  /** Adds an SSH host with a new key. */
  createSshHost(
    input: SshHostInput,
  ): Promise<{ host: HostSummary; publicKey: SshHostPublicKey }>;
  /**
   * A new command for the host. An older one ends at once; the agent it has,
   * or its SSH connection, stays until the new one is used. An SSH host turns
   * into an agent host then. It gives the agent libvirt while Rebroid uses the
   * virtual machines of the host.
   */
  enrol(
    hostId: HostId,
    address: string,
    options: Omit<AgentCommandOptions, 'virtualMachines'>,
  ): Promise<HostEnrolment>;
  update(hostId: HostId, input: HostUpdate): Promise<HostSummary>;
  /** Closes the host's connections and deletes its record. */
  remove(hostId: HostId): Promise<void>;

  // ---- SSH hosts only ----

  /** Pins the host key the administrator confirmed and reconnects. */
  acceptHostKey(hostId: HostId, fingerprint: string): Promise<void>;
  /**
   * Connects to the host now instead of after the retry wait, and returns the
   * host once that attempt ended. A host that is disabled or connected is
   * returned as it is.
   */
  reconnect(hostId: HostId): Promise<HostSummary>;
  /**
   * The public half of the host's newest key; `from` are the addresses for
   * the suggested line. `InvalidState` once the host has connected with it.
   */
  getPublicKey(hostId: HostId, from?: string[]): Promise<SshHostPublicKey>;
  /**
   * Generates a new key pair and returns its public key. The old key stays in
   * use until a connect with the new one succeeds.
   */
  rekey(hostId: HostId, from?: string[]): Promise<SshHostPublicKey>;
}
