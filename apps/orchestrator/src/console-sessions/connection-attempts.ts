import { localHostId } from '@rebroid/core/contracts/host-values';
import type { ConsoleCloseReason } from './console-close-reasons';

/** Where a session goes. A computer without a fixed address has another name that stays the same. */
export interface AttemptedComputer {
  /** The host that connects, when it is not Rebroid's own. */
  hostId?: string;
  host: string;
  port: number;
}

export const attemptLimits = {
  windowMs: 5 * 60_000,
  /** Sessions of one account. */
  opens: 30,
  /** Sessions of one account with one computer that did not open. */
  failures: 10,
} as const;

/** The reasons that tell something about the computer: whether it answers, and whether a password is right. */
const tellsAboutComputer = (reason: ConsoleCloseReason) =>
  reason.startsWith('remote_') ||
  reason === 'console_auth_unsupported' ||
  reason === 'sign_in_refused';

/** Counts what happened under each key in the last minutes. */
class RecentCounts {
  private readonly times = new Map<string, number[]>();

  count(key: string): number {
    return this.recentOf(this.times.get(key)).length;
  }

  add(key: string) {
    for (const [known, times] of this.times) {
      if (this.recentOf(times).length === 0) this.times.delete(known);
    }
    this.times.set(key, [...this.recentOf(this.times.get(key)), Date.now()]);
  }

  clear(key: string) {
    this.times.delete(key);
  }

  private recentOf(times: readonly number[] = []) {
    const since = Date.now() - attemptLimits.windowMs;
    return times.filter((time) => time > since);
  }
}

/** By address, so that saving the same one again does not start anew. */
export const computerKeyOf = (
  userId: string,
  { hostId = localHostId, host, port }: AttemptedComputer,
) => JSON.stringify([userId, hostId, host.toLowerCase(), port]);

/**
 * How often accounts connect, so that remote desktops are neither a port
 * scanner nor a way to guess passwords. In memory only.
 */
export class ConnectionAttempts {
  private readonly opens = new RecentCounts();
  private readonly failed = new RecentCounts();

  allows(userId: string, endpoint: AttemptedComputer): boolean {
    return (
      this.opens.count(userId) < attemptLimits.opens &&
      this.failed.count(computerKeyOf(userId, endpoint)) <
        attemptLimits.failures
    );
  }

  /** The account got a session, which opens once at most. */
  started(userId: string) {
    this.opens.add(userId);
  }

  opened(userId: string, endpoint: AttemptedComputer) {
    this.failed.clear(computerKeyOf(userId, endpoint));
  }

  /** The session ended before it opened. */
  notOpened(
    userId: string,
    endpoint: AttemptedComputer,
    reason: ConsoleCloseReason,
  ) {
    if (tellsAboutComputer(reason))
      this.failed.add(computerKeyOf(userId, endpoint));
  }
}
