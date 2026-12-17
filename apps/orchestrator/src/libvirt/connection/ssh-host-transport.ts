import {
  ConnectionClosedError,
  SshAuthenticationError,
  SshHostKeyMismatchError,
  type ConnectOptions,
  type LibvirtClient,
} from '@rebroid/libvirt-rpc';
import {
  connectSsh,
  openSshSession,
  type SshSession,
  type SshTarget,
} from '@rebroid/libvirt-rpc/ssh';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostKeyPinning } from '../hosts/host-key-pins';
import { HostKeyUnavailableError } from '../hosts/host-private-keys';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { isPackageTimeout } from './error-mapping';
import { productionVersionPolicy } from './host-info';
import { HostConnectError, safeReason } from './host-reasons';
import type { HostTransport } from './host-transport';

/**
 * A well-formed fingerprint no key has. `connectSsh` requires a pinned host
 * key, so the first connect offers this one: the server's key never matches,
 * the transport rejects it before authenticating, and the error carries the
 * key the server presented. Nothing secret has been sent at that point.
 */
const PROBE_FINGERPRINT = `SHA256:${'A'.repeat(43)}`;

const DEFAULT_PORT = 22;

/**
 * After the host rejected a pending key, other opens skip it for this long, so
 * the event connection, the pool slots and a console that open together make
 * one failed login between them. Matches the longest reconnect delay, so each
 * reconnect cycle tries the key again.
 */
export const PENDING_KEY_RETRY_MS = 30_000;

/** A host's sealed keys, as stored. */
interface StoredHostKeys {
  current: string | null;
  /** A re-keyed pair that has not connected yet. */
  pending: string | null;
}

export interface SshHostTransportDependencies {
  pins: HostKeyPinning;
  /** The host's sealed keys, read fresh for each attempt. */
  storedKeys: (hostId: string) => Promise<StoredHostKeys>;
  /** A sealed key as PEM; throws `HostKeyUnavailableError`. */
  openKey: (hostId: string, sealed: string | null) => string;
  /** Makes the pending key current after it connected. */
  promote: (hostId: string, sealedPending: string) => Promise<void>;
  /** `connectSsh`, replaceable in tests. */
  connect?: typeof connectSsh;
  /** `openSshSession`, replaceable in tests. */
  session?: typeof openSshSession;
  /** The clock for the pending-key retry window, replaceable in tests. */
  now?: () => number;
}

/** One way of reaching the host once its key and pin are settled. */
type Attempt<T> = (target: SshTarget, signal: AbortSignal) => Promise<T>;

const errnoOf = (error: unknown): string | undefined => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
};

/**
 * Reaches a remote host through the package's in-process SSH transport. The
 * private key is opened for each attempt and handed over in memory; the host
 * key is pinned on the first connect and checked before authentication on
 * every later one.
 *
 * Errors are mapped as the spec says: a changed host key is
 * `host-key-changed`, a rejected key `Denied`, a timeout `Timeout`, and a
 * remote exit or lost connection `ConnectionLost`.
 */
export class SshHostTransport implements HostTransport {
  readonly uri = 'qemu:///system';
  readonly versionPolicy = productionVersionPolicy;
  readonly #connect: typeof connectSsh;
  readonly #session: typeof openSshSession;
  #pinned: string | null;
  /** The sealed pending key the host last rejected, and when. */
  #rejectedPending: { sealed: string; at: number } | null = null;

  constructor(
    private readonly host: LibvirtHost,
    private readonly deps: SshHostTransportDependencies,
  ) {
    this.#connect = deps.connect ?? connectSsh;
    this.#session = deps.session ?? openSshSession;
    this.#pinned = host.pinnedFingerprint;
  }

  /** Lets the next attempt try a re-keyed key the host rejected, without waiting out its window. */
  retryNow(): void {
    this.#rejectedPending = null;
  }

  open(options: ConnectOptions, signal: AbortSignal): Promise<LibvirtClient> {
    return this.#establish(
      (target, attemptSignal) =>
        this.#connect(target, { ...options, signal: attemptSignal }),
      signal,
    );
  }

  /**
   * Opens an SSH session without a command, for console channels, with the
   * same key, pin, host-key handling and error mapping as `open`.
   */
  openSession(signal: AbortSignal): Promise<SshSession> {
    return this.#establish(
      (target, attemptSignal) =>
        this.#session(target, { signal: attemptSignal }),
      signal,
    );
  }

  async #establish<T>(attempt: Attempt<T>, signal: AbortSignal): Promise<T> {
    const stored = await this.deps.storedKeys(this.host.id);
    const pending = this.#pendingRecentlyRejected(stored.pending)
      ? null
      : this.#tryOpen(stored.pending);
    const current = pending === null ? this.#openCurrent(stored.current) : null;
    const probeKey = pending ?? current ?? this.#openCurrent(stored.current);
    const hostKey = this.#pinned ?? (await this.#pinFirstKey(probeKey, signal));
    if (pending !== null && stored.pending !== null) {
      // The new key replaces the old one with the first connect it makes.
      const client = await this.#tryConnect(pending, hostKey, attempt, signal);
      if (client === null) {
        this.#rejectedPending = {
          sealed: stored.pending,
          at: (this.deps.now ?? Date.now)(),
        };
      } else {
        this.#rejectedPending = null;
        // A failed write leaves the key pending; the next connect promotes it.
        await this.deps
          .promote(this.host.id, stored.pending)
          .catch(() => undefined);
        return client;
      }
    }
    const key = current ?? this.#openCurrent(stored.current);
    return this.#connectWith(key, hostKey, attempt, signal);
  }

  #pendingRecentlyRejected(sealed: string | null): boolean {
    const rejected = this.#rejectedPending;
    return (
      rejected !== null &&
      rejected.sealed === sealed &&
      (this.deps.now ?? Date.now)() - rejected.at < PENDING_KEY_RETRY_MS
    );
  }

  /** Connects with a re-keyed key; null when the host does not accept it yet. */
  async #tryConnect<T>(
    privateKey: string,
    hostKey: string,
    attempt: Attempt<T>,
    signal: AbortSignal,
  ): Promise<T | null> {
    try {
      return await this.#connectWith(privateKey, hostKey, attempt, signal);
    } catch (error) {
      if (error instanceof LibvirtAdapterError && error.kind === 'Denied') {
        return null;
      }
      throw error;
    }
  }

  async #connectWith<T>(
    privateKey: string,
    hostKey: string,
    attempt: Attempt<T>,
    signal: AbortSignal,
  ): Promise<T> {
    try {
      return await attempt(this.#target(privateKey, hostKey), signal);
    } catch (error) {
      throw this.#mapped(error);
    }
  }

  #tryOpen(sealed: string | null): string | null {
    if (sealed === null) return null;
    try {
      return this.deps.openKey(this.host.id, sealed);
    } catch {
      return null;
    }
  }

  #openCurrent(sealed: string | null): string {
    try {
      return this.deps.openKey(this.host.id, sealed);
    } catch (error) {
      if (!(error instanceof HostKeyUnavailableError)) throw error;
      throw new HostConnectError('unreachable', safeReason('key_unavailable'));
    }
  }

  #target(privateKey: string, hostKey: string): SshTarget {
    return {
      host: this.host.address ?? '',
      port: this.host.port ?? DEFAULT_PORT,
      username: this.host.username ?? '',
      privateKey,
      hostKey,
    };
  }

  /** Trust on first use: reads the presented key with the probe, then pins it. */
  async #pinFirstKey(privateKey: string, signal: AbortSignal) {
    try {
      const client = await this.#connect(
        this.#target(privateKey, PROBE_FINGERPRINT),
        { uri: this.uri, signal },
      );
      void client.close().catch(() => undefined);
      throw new LibvirtAdapterError('Failed');
    } catch (error) {
      if (error instanceof SshHostKeyMismatchError) {
        this.#pinned = await this.deps.pins.pin(
          this.host.id,
          error.fingerprint,
        );
        return this.#pinned;
      }
      throw this.#mapped(error);
    }
  }

  #mapped(error: unknown): unknown {
    if (error instanceof SshHostKeyMismatchError) {
      this.deps.pins.presented(this.host.id, error.fingerprint);
      return new HostConnectError(
        'host-key-changed',
        safeReason('host-key-changed'),
        { cause: error },
      );
    }
    if (error instanceof SshAuthenticationError) {
      return new LibvirtAdapterError('Denied');
    }
    if (
      error instanceof RangeError &&
      error.message.startsWith('invalid ssh private key')
    ) {
      // An unusable key in the record: never echo the message.
      return new HostConnectError('unreachable', safeReason('key_unavailable'));
    }
    if (error instanceof ConnectionClosedError) {
      const cause = (error as { cause?: unknown }).cause;
      if (isPackageTimeout(error)) return new LibvirtAdapterError('Timeout');
      // A socket error such as ECONNREFUSED is classified from its errno.
      if (errnoOf(cause) !== undefined) return cause;
      return new LibvirtAdapterError('ConnectionLost');
    }
    return error;
  }
}
