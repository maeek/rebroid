import type {
  AgentAccess,
  AgentStatus,
  NewAgentRefusal,
} from '@rebroid/agent-protocol';

/** Injection token for the agents of the hosts. */
export const HOST_AGENTS = Symbol('HOST_AGENTS');

export type ConnectedAgent = Pick<
  Extract<AgentStatus, { status: 'connected' }>,
  'duplicate'
> & { version: string; address: string };

/** A command given for a host that no agent has taken it over with. */
export interface OpenEnrolment {
  /** The last agent that used it and did not get the host. */
  refusal: NewAgentRefusal | null;
}

export interface HostAgentsPort extends AgentAccess {
  /**
   * Accepting a host that is accepted already hands it over: the new listener
   * hears its status at once, an agent that is linked stays so, and the
   * function the older call returned does nothing any more.
   */
  accept: AgentAccess['accept'];
  /** The agent of an accepted host while it is linked. */
  connectedAgent(hostId: string): ConnectedAgent | null;
  openEnrolment(hostId: string): OpenEnrolment | null;
  /**
   * Stores a new token for the host and overwrites an open one. `address` is
   * where its agent reaches Rebroid; without a port it gets the published one.
   * Makes the authority when there is none, or none that can be opened.
   */
  issueToken(
    hostId: string,
    address: string,
  ): Promise<{ token: string; expiresAt: Date }>;
  /**
   * Call after a host was removed: closes its sessions, and drops the
   * authority and the listener when no host is left that was given a token.
   */
  hostRemoved(hostId: string): Promise<void>;
  /** Ends every connection as a shutdown does. Agents then try again at once. */
  close(): Promise<void>;
}
