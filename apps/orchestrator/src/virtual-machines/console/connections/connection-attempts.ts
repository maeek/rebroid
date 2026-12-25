export const connectionAttemptLimits = {
  windowMs: 5 * 60_000,
  /** Sessions of one account on linked remote desktops. */
  opens: 30,
} as const;

/**
 * How often accounts open linked remote desktops, so that these are neither a
 * port scanner nor a way to guess passwords. In memory only.
 */
export class ConnectionAttempts {
  private readonly opens = new Map<string, number[]>();

  /** Counts a session that is about to start. False, and nothing counted, over the limit. */
  take(userId: string): boolean {
    const now = Date.now();
    const since = now - connectionAttemptLimits.windowMs;
    // The latest is the last one, so an account is forgotten once that is old.
    for (const [known, times] of this.opens) {
      if ((times.at(-1) ?? 0) <= since) this.opens.delete(known);
    }
    const recent = (this.opens.get(userId) ?? []).filter(
      (time) => time > since,
    );
    if (recent.length >= connectionAttemptLimits.opens) return false;
    this.opens.set(userId, [...recent, now]);
    return true;
  }
}
