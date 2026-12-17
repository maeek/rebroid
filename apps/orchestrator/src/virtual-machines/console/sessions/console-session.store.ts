import { randomUUID } from 'node:crypto';
import type { ConsoleCapabilities } from './console-session-policy';

/** The path of a session's browser WebSocket, behind the edge's `/console/vm/sessions/` location. */
export const consoleSessionsPath = '/console/vm/sessions';

/** How long a minted session waits for its browser. */
export const admitWindowMs = 60_000;

export interface ConsoleSession {
  readonly id: string;
  readonly userId: string;
  readonly scope: 'all' | 'owner';
  readonly hostId: string;
  readonly uuid: string;
  /** The run the session was minted for. */
  readonly domainId: number;
  /** What web granted the user when the session was minted. */
  readonly capabilities: ConsoleCapabilities;
  readonly createdAt: number;
  readonly admitBy: number;
  /** Set when an upgrade claims the session: a session is admitted once. */
  admitted: boolean;
  /** Set while the pipe runs. */
  open: boolean;
}

export interface ConsoleLimits {
  maxPerMachine: number;
  maxPerUser: number;
  maxSessions: number;
}

export type ConsoleLimit = 'machine' | 'user' | 'total';

export type NewConsoleSession = Pick<
  ConsoleSession,
  'userId' | 'scope' | 'hostId' | 'uuid' | 'domainId' | 'capabilities'
>;

/**
 * The sessions of this process, in memory only: a restart ends them all.
 * A session counts toward the limits from its mint until it closes, or until
 * its admit window passes without an open pipe.
 */
export class ConsoleSessionStore {
  private readonly sessions = new Map<string, ConsoleSession>();

  /** Stores a new session unless a limit is reached; names the limit then. */
  mint(
    input: NewConsoleSession,
    limits: ConsoleLimits,
    now: number,
  ): { session: ConsoleSession } | { limit: ConsoleLimit } {
    this.purge(now);
    const limit = this.limitReached(input, limits);
    if (limit) return { limit };
    const session: ConsoleSession = {
      ...input,
      id: randomUUID(),
      createdAt: now,
      admitBy: now + admitWindowMs,
      admitted: false,
      open: false,
    };
    this.sessions.set(session.id, session);
    return { session };
  }

  /**
   * Takes a session for an upgrade. Unknown, expired and already taken
   * sessions are all null: a session can be taken once.
   */
  claim(id: string, now: number): ConsoleSession | null {
    this.purge(now);
    const session = this.sessions.get(id);
    if (!session || session.admitted) return null;
    session.admitted = true;
    return session;
  }

  /** Forgets a session. */
  remove(session: ConsoleSession) {
    this.sessions.delete(session.id);
  }

  /** The sessions that have not been claimed yet and match. */
  pending(match: (session: ConsoleSession) => boolean): ConsoleSession[] {
    return [...this.sessions.values()].filter(
      (session) => !session.admitted && match(session),
    );
  }

  /** How many other sessions are open for the same machine, user and in all. */
  openCounts(session: ConsoleSession) {
    let machine = 0;
    let user = 0;
    let total = 0;
    for (const other of this.sessions.values()) {
      if (!other.open || other === session) continue;
      total += 1;
      if (other.userId === session.userId) user += 1;
      if (other.hostId === session.hostId && other.uuid === session.uuid) {
        machine += 1;
      }
    }
    return { machine, user, total };
  }

  /** Drops every session that was never opened. */
  clearPending() {
    for (const session of this.sessions.values()) {
      if (!session.open) this.sessions.delete(session.id);
    }
  }

  private purge(now: number) {
    for (const session of this.sessions.values()) {
      if (!session.open && now >= session.admitBy) {
        this.sessions.delete(session.id);
      }
    }
  }

  private limitReached(
    input: NewConsoleSession,
    limits: ConsoleLimits,
  ): ConsoleLimit | null {
    let machine = 0;
    let user = 0;
    for (const session of this.sessions.values()) {
      if (session.userId === input.userId) user += 1;
      if (session.hostId === input.hostId && session.uuid === input.uuid) {
        machine += 1;
      }
    }
    if (machine >= limits.maxPerMachine) return 'machine';
    if (user >= limits.maxPerUser) return 'user';
    if (this.sessions.size >= limits.maxSessions) return 'total';
    return null;
  }
}
