/** How long a minted session waits for its browser. */
export const admitWindowMs = 60_000;

/** What every kind says about a session. A kind extends it with its own data, such as the run. */
export interface ConsoleSessionData {
  /** What the browser presents to open the session, or a digest of it. Never logged. */
  readonly id: string;
  readonly userId: string;
  /** Names what the session opens, unique within its kind. */
  readonly targetKey: string;
}

interface ConsoleSessionState {
  readonly createdAt: number;
  readonly admitBy: number;
  /** Set when an upgrade claims the session: a session is admitted once. */
  admitted: boolean;
  /** Set while the pipe runs. */
  open: boolean;
}

export type ConsoleSession<S extends ConsoleSessionData> = S &
  ConsoleSessionState;

export interface ConsoleLimits {
  maxPerTarget: number;
  maxPerUser: number;
  maxSessions: number;
}

export type ConsoleLimit = 'target' | 'user' | 'total';

/**
 * The sessions of one kind in this process, in memory only: a restart ends
 * them all. A session counts toward the limits from its mint until it closes,
 * or until its admit window passes and no browser took it.
 */
export class ConsoleSessionStore<S extends ConsoleSessionData> {
  private readonly sessions = new Map<string, ConsoleSession<S>>();

  /** Stores a new session unless a limit is reached; names the limit then. */
  mint(
    input: S,
    limits: ConsoleLimits,
    now: number,
  ): { session: ConsoleSession<S> } | { limit: ConsoleLimit } {
    this.purge(now);
    const limit = this.limitReached(input, limits);
    if (limit) return { limit };
    const session: ConsoleSession<S> = {
      ...input,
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
  claim(id: string, now: number): ConsoleSession<S> | null {
    this.purge(now);
    const session = this.sessions.get(id);
    if (!session || session.admitted) return null;
    session.admitted = true;
    return session;
  }

  /** Forgets a session. */
  remove(session: ConsoleSession<S>) {
    this.sessions.delete(session.id);
  }

  /** The sessions that have not been claimed yet and match. */
  pending(match: (session: ConsoleSession<S>) => boolean): ConsoleSession<S>[] {
    return [...this.sessions.values()].filter(
      (session) => !session.admitted && match(session),
    );
  }

  /** How many other sessions are open for the same target, user and in all. */
  openCounts(session: ConsoleSession<S>) {
    let target = 0;
    let user = 0;
    let total = 0;
    for (const other of this.sessions.values()) {
      if (!other.open || other === session) continue;
      total += 1;
      if (other.userId === session.userId) user += 1;
      if (other.targetKey === session.targetKey) target += 1;
    }
    return { target, user, total };
  }

  private purge(now: number) {
    for (const session of this.sessions.values()) {
      if (!session.admitted && now >= session.admitBy) {
        this.sessions.delete(session.id);
      }
    }
  }

  private limitReached(input: S, limits: ConsoleLimits): ConsoleLimit | null {
    let target = 0;
    let user = 0;
    for (const session of this.sessions.values()) {
      if (session.userId === input.userId) user += 1;
      if (session.targetKey === input.targetKey) target += 1;
    }
    if (target >= limits.maxPerTarget) return 'target';
    if (user >= limits.maxPerUser) return 'user';
    if (this.sessions.size >= limits.maxSessions) return 'total';
    return null;
  }
}
