import { Injectable } from '@nestjs/common';
import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import type { HostId } from '../contracts/libvirt-host';

/**
 * What a hook gets when a host's event connection is up.
 * @public
 */
export interface EventConnectionSession {
  hostId: HostId;
  /**
   * The event connection's client. Register event subscriptions on it and
   * nothing slow: it also carries the host's keepalive and quick resync reads.
   */
  client: LibvirtClient;
  /** Aborts when this event connection ends: lost, or closed by a disable or shutdown. Use it as every subscription's lifetime. */
  signal: AbortSignal;
}

/**
 * Where inventory events hook into a host's connection lifecycle. All
 * members are optional.
 */
export interface HostConnectionHook {
  /**
   * Runs on every connect of the event connection, after the handshake and the
   * version gate and before the host is `connected`. Register subscriptions
   * here and resolve once the daemon has them. A rejection fails the attempt:
   * the connection closes and the host retries with backoff.
   */
  subscribe?(session: EventConnectionSession): Promise<void>;
  /**
   * Runs right after the host became `connected`, so pool reads work. Do the
   * full resync here and then emit `resynced`. Must not throw; it runs on a
   * detached promise and its errors are logged.
   */
  connected?(hostId: HostId): void | Promise<void>;
  /**
   * Runs when a connection that had been `connected` ends, whether it was
   * lost or closed on purpose. Emit `disconnected` here.
   */
  disconnected?(hostId: HostId, cause: 'lost' | 'closed'): void;
}

/** The hooks every host connection runs. Add yours in `onModuleInit`. */
@Injectable()
export class HostConnectionHooks {
  readonly #hooks = new Set<HostConnectionHook>();

  /** Returns a function that removes the hook again. */
  add(hook: HostConnectionHook): () => void {
    this.#hooks.add(hook);
    return () => this.#hooks.delete(hook);
  }

  list(): HostConnectionHook[] {
    return [...this.#hooks];
  }
}
