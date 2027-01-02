import type {
  AgentAccess,
  AgentStatus,
  NewAgentRefusal,
} from '@rebroid/agent-protocol';
import type { AgentCompatibility } from '@rebroid/core/contracts/host-agents';

/** Injection token for the agents of the hosts. */
export const HOST_AGENTS = Symbol('HOST_AGENTS');

export type ConnectedAgent = Pick<
  Extract<AgentStatus, { status: 'connected' }>,
  'duplicate'
> & {
  version: string;
  address: string;
  services: readonly string[];
  /** What its version means for this Rebroid. */
  compatibility: AgentCompatibility;
};

/** A command given for a host that no agent has taken it over with. */
export interface OpenEnrolment {
  /** The last agent that used it and did not get the host. */
  refusal: NewAgentRefusal | null;
}

/** A host that is reached through an agent. */
export interface AgentHostRecord {
  id: string;
  name: string;
  enabled: boolean;
  /** Whether Rebroid uses the container engine that its agent may serve. */
  docker: boolean;
  /** Whether remote desktops may connect from it. */
  remoteDesktops: boolean;
  /** The names of what its agent served when it last connected. Null when none has said so yet. */
  services: readonly string[] | null;
}

export interface HostAgentsPort extends AgentAccess {
  /**
   * Accepting a host that is accepted already hands it over: the new listener
   * hears its status at once, an agent that is linked stays so, and the
   * function the older call returned does nothing any more.
   *
   * This is the consumer named `''`.
   */
  accept: AgentAccess['accept'];
  /**
   * Lets several follow the agent of one host. Accepting it as one consumer
   * hands over only from the same consumer, and the agent stays linked until
   * the last one leaves.
   */
  consumer(name: string): AgentAccess;
  /** The hosts that are reached through an agent, also disabled ones, from memory. */
  hosts(): AgentHostRecord[];
  /** What an administrator named Rebroid's own host, from memory. Null while it has no name of its own. */
  localHostName(): string | null;
  /** Called after `hosts` changed. */
  subscribeHosts(listener: () => void): () => void;
  /** Reads the hosts again. Call after their records changed. */
  hostsChanged(): Promise<void>;
  /** The agent of an accepted host while it is linked. */
  connectedAgent(hostId: string): ConnectedAgent | null;
  openEnrolment(hostId: string): OpenEnrolment | null;
  /**
   * Stores a new token for the host and overwrites an open one. `address` is
   * the origin its agent reaches Rebroid at; without a scheme it is https.
   * Makes the authority when there is none, or none that can be opened.
   */
  issueToken(
    hostId: string,
    address: string,
  ): Promise<{ token: string; expiresAt: Date }>;
  /**
   * Call after a host was removed: closes its sessions, tells who still
   * follows it that it has no agent, and drops the authority when no host is
   * left that was given a token.
   */
  hostRemoved(hostId: string): Promise<void>;
  /** Ends every connection as a shutdown does. Agents then try again at once. */
  close(): Promise<void>;
}
