import { isolate } from "../shared/fault-isolation";
import type { DisplaySession } from "./display.types";

/**
 * Holds display sessions, purges released and expired ones, and notifies close
 * listeners. Listeners may reenter the store while a purge is in progress.
 */
export class DisplaySessionStore {
  // Every stored expiry is at or after this time. Renewals may leave it early.
  private nextExpiryCheck = Infinity;
  private readonly sessions = new Map<string, DisplaySession>();
  private readonly closeListeners = new Set<(sessionId: string) => void>();

  get size() {
    return this.sessions.size;
  }

  /** A snapshot of the stored sessions. */
  values() {
    return [...this.sessions.values()];
  }

  /** Iterates the live map, skipping sessions removed during iteration. */
  live() {
    return this.sessions.values();
  }

  get(id: string) {
    return this.sessions.get(id);
  }

  add(session: DisplaySession) {
    this.sessions.set(session.id, session);
    this.nextExpiryCheck = Math.min(this.nextExpiryCheck, session.expiresAt);
  }

  delete(id: string) {
    this.sessions.delete(id);
  }

  /** Purges only when a stored expiry may have passed. */
  purgeIfDue(now: number) {
    if (now >= this.nextExpiryCheck) this.purge(now);
  }

  purge(now = Date.now()) {
    this.nextExpiryCheck = Infinity;
    for (const [id, session] of this.sessions) {
      if (session.status === "released" || session.expiresAt <= now) {
        session.status = "expired";
        this.sessions.delete(id);
        // A close listener can reenter touch before the rest of the map is checked.
        this.nextExpiryCheck = -Infinity;
        this.notifyClosed(id);
      } else {
        this.nextExpiryCheck = Math.min(
          this.nextExpiryCheck,
          session.expiresAt,
        );
      }
    }
  }

  extend(session: DisplaySession, ttlSeconds: number) {
    const now = Date.now();
    session.lastActivityAt = now;
    session.expiresAt = Math.min(now + ttlSeconds * 1000, session.maxExpiresAt);
    // The first renewal may shorten a caller-supplied TTL.
    this.nextExpiryCheck = Math.min(this.nextExpiryCheck, session.expiresAt);
  }

  onClosed(listener: (sessionId: string) => void): () => void {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  notifyClosed(sessionId: string): void {
    // Close listeners stop streams for this session. They also run from socket data callbacks via
    // touch(), so a failure must not escape or skip the other listeners.
    for (const listener of this.closeListeners) {
      isolate(`display session ${sessionId} close listener`, () =>
        listener(sessionId),
      );
    }
  }
}
