export const ZONES = Symbol('ZONES');

/** The account that wants to run a machine somewhere, as a request names it. */
export interface ZoneMember {
  userId: string;
  /** `all` is an administrator, who may use every agent. */
  scope: 'all' | 'owner';
  /** Without them only the zones of everyone and of the account itself count. */
  groupIds?: readonly string[];
}

/**
 * Who may run machines on which host. A kind asks when a machine is created or
 * started on behalf of an account, and never when one is opened or stopped.
 * While agents are turned off everything runs on Rebroid's own host, and every
 * answer is yes.
 */
export interface ZonesPort {
  mayUse(member: ZoneMember, hostId: string): boolean;
  /** Throws 403 `agent_not_allowed`. */
  assertMayUse(member: ZoneMember, hostId: string): void;
  /** Whether the host is there for every account, so that nobody has to ask for groups. */
  isForEveryone(hostId: string): boolean;
  /** Puts a new host into these zones, or into the default one. */
  addHost(hostId: string, zoneIds?: readonly string[]): Promise<void>;
  /** Takes a deleted host out of every zone. */
  removeHost(hostId: string): Promise<void>;
  /** Throws 400 for a zone that does not exist. */
  assertExist(zoneIds: readonly string[]): void;
}
