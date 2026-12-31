import type { RemoteDesktopAttempt } from '@rebroid/core/contracts/remote-desktops';
import type { ConsoleCloseReason } from './console-close-reasons';
import { type AttemptedComputer, computerKeyOf } from './connection-attempts';

const perComputer = 10;
const maxComputers = 1_000;

/** Somebody ended it, or the machine did. */
const saysNothing: ReadonlySet<ConsoleCloseReason> = new Set([
  'closed',
  'revoked',
  'idle',
  'workflow',
  'machine_stopped',
]);

/** What became of each account's last connections to a computer, for its diagnostics. In memory only. */
export class RecentAttempts {
  private readonly attempts = new Map<string, RemoteDesktopAttempt[]>();

  of(userId: string, computer: AttemptedComputer): RemoteDesktopAttempt[] {
    return this.attempts.get(computerKeyOf(userId, computer)) ?? [];
  }

  /** `reason` is null for one that opened. */
  add(
    userId: string,
    computer: AttemptedComputer,
    reason: ConsoleCloseReason | null,
    methods: readonly string[] | null,
  ) {
    if (reason && saysNothing.has(reason)) return;
    const key = computerKeyOf(userId, computer);
    const attempt: RemoteDesktopAttempt = {
      at: new Date().toISOString(),
      problem: reason,
      methods: methods && [...methods],
    };
    const attempts = [attempt, ...this.of(userId, computer)];
    // The computer that was used last is the last of the map.
    this.attempts.delete(key);
    this.attempts.set(key, attempts.slice(0, perComputer));
    if (this.attempts.size <= maxComputers) return;
    const [oldest] = this.attempts.keys();
    this.attempts.delete(oldest);
  }
}
