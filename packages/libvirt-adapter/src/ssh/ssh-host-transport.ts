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
import pLimit from 'p-limit';
import { isPackageTimeout } from '../connection/error-mapping';
import { productionVersionPolicy } from '../connection/host-info';
import { HostConnectError, safeReason } from '../connection/host-reasons';
import type { HostTransport } from '../connection/host-transport';
import { LibvirtAdapterError } from '../contracts/libvirt-error';

/**
 * A well-formed fingerprint no key has. `connectSsh` requires a pinned host
 * key, so the first connect offers this one: the server's key never matches,
 * the transport rejects it before authenticating, and the error carries the
 * key the server presented. Nothing secret has been sent at that point.
 */
const PROBE_FINGERPRINT = `SHA256:${'A'.repeat(43)}`;

/**
 * SSH connections of one host that are being opened at once. The lanes, the
 * uploads and the consoles have up to 12, each with at most one session, so
 * sshd's `MaxSessions` never counts more than one on a connection. Its
 * `MaxStartups` (10:30:100) starts refusing when 10 have not authenticated yet.
 */
const MAX_OPENING = 3;

/**
 * After the host rejected a pending key, other opens skip it for this long, so
 * the connections that open together make one failed login between them.
 * Matches the longest reconnect delay, so each reconnect cycle tries the key
 * again.
 */
export const PENDING_KEY_RETRY_MS = 30_000;

export interface SshHostAddress {
  address: string;
  port: number;
  username: string;
}

/**
 * The keys of one SSH host. A private key is sealed everywhere but in what
 * `open` returns.
 */
export interface SshHostKeys {
  /** The fingerprint of the host key to expect; null before the first connect. */
  readonly pinnedFingerprint: string | null;
  /** Pins `fingerprint` unless one is already pinned; returns the pinned one. */
  pin(fingerprint: string): Promise<string>;
  /** Records the key the host presented in place of the pinned one. */
  presented(fingerprint: string): void;
  /** The sealed private keys, read fresh for each attempt. */
  stored(): Promise<{
    current: string | null;
    /** A re-keyed pair that has not connected yet. */
    pending: string | null;
  }>;
  /** A sealed key as PEM; null when it cannot be opened. */
  open(sealed: string): string | null;
  /** Makes the pending key current after it connected. */
  promote(sealedPending: string): Promise<void>;
}

/** What opens the SSH connections, replaceable in tests. */
export interface SshOpeners {
  connect: typeof connectSsh;
  session: typeof openSshSession;
}

/** One way of reaching the host once its key and pin are settled. */
type Attempt<T> = (target: SshTarget, signal: AbortSignal) => Promise<T>;

const errnoOf = (error: unknown): string | undefined => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
};

/**
 * Reaches a host through the package's in-process SSH transport. The private
 * key is opened for each attempt and handed over in memory; the host key is
 * pinned on the first connect and checked before authentication on every
 * later one.
 */
export class SshHostTransport implements HostTransport {
  readonly uri = 'qemu:///system';
  readonly versionPolicy = productionVersionPolicy;
  readonly #opening = pLimit(MAX_OPENING);
  #pinned: string | null;
  /** The sealed pending key that is being tried or that the host rejected, and since when. */
  #triedPending: { sealed: string; at: number } | null = null;

  constructor(
    private readonly host: SshHostAddress,
    private readonly keys: SshHostKeys,
    private readonly openers: SshOpeners = {
      connect: connectSsh,
      session: openSshSession,
    },
  ) {
    this.#pinned = keys.pinnedFingerprint;
  }

  /** Lets the next attempt try a re-keyed key the host rejected, without waiting out its window. */
  retryNow(): void {
    this.#triedPending = null;
  }

  open(options: ConnectOptions, signal: AbortSignal): Promise<LibvirtClient> {
    return this.#establish(
      (target, attemptSignal) =>
        this.openers.connect(target, { ...options, signal: attemptSignal }),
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
        this.openers.session(target, { signal: attemptSignal }),
      signal,
    );
  }

  #establish<T>(attempt: Attempt<T>, signal: AbortSignal): Promise<T> {
    return this.#opening(async () => {
      signal.throwIfAborted();
      const { current, pending } = await this.keys.stored();
      const pendingKey =
        pending === null || this.#recentlyTried(pending)
          ? null
          : this.keys.open(pending);
      if (pending !== null && pendingKey !== null) {
        const opened = await this.#tryPending(
          pending,
          pendingKey,
          attempt,
          signal,
        );
        if (opened) return opened.value;
      }
      const key = current === null ? null : this.keys.open(current);
      if (key === null) {
        throw new HostConnectError(
          'unreachable',
          safeReason('key_unavailable'),
        );
      }
      return this.#connectWith(key, attempt, signal);
    });
  }

  #recentlyTried(sealed: string): boolean {
    const tried = this.#triedPending;
    return (
      tried?.sealed === sealed && Date.now() - tried.at < PENDING_KEY_RETRY_MS
    );
  }

  /** Connects with a re-keyed key; null when the host does not accept it yet. */
  async #tryPending<T>(
    sealed: string,
    privateKey: string,
    attempt: Attempt<T>,
    signal: AbortSignal,
  ): Promise<{ value: T } | null> {
    // Set before the attempt, so that opens beside it use the current key.
    this.#triedPending = { sealed, at: Date.now() };
    try {
      const value = await this.#connectWith(privateKey, attempt, signal);
      // A failed write leaves the key pending; a later connect promotes it.
      await this.keys.promote(sealed).catch(() => undefined);
      this.#triedPending = null;
      return { value };
    } catch (error) {
      if (error instanceof LibvirtAdapterError && error.kind === 'Denied') {
        return null;
      }
      this.#triedPending = null;
      throw error;
    }
  }

  async #connectWith<T>(
    privateKey: string,
    attempt: Attempt<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const hostKey =
      this.#pinned ?? (await this.#pinFirstKey(privateKey, signal));
    try {
      return await attempt(this.#target(privateKey, hostKey), signal);
    } catch (error) {
      throw this.#mapped(error);
    }
  }

  #target(privateKey: string, hostKey: string): SshTarget {
    const { address, port, username } = this.host;
    return { host: address, port, username, privateKey, hostKey };
  }

  /** Trust on first use: reads the presented key with the probe, then pins it. */
  async #pinFirstKey(privateKey: string, signal: AbortSignal) {
    try {
      const client = await this.openers.connect(
        this.#target(privateKey, PROBE_FINGERPRINT),
        { uri: this.uri, signal },
      );
      void client.close().catch(() => undefined);
      throw new LibvirtAdapterError('Failed');
    } catch (error) {
      if (error instanceof SshHostKeyMismatchError) {
        this.#pinned = await this.keys.pin(error.fingerprint);
        return this.#pinned;
      }
      throw this.#mapped(error);
    }
  }

  #mapped(error: unknown): unknown {
    if (error instanceof SshHostKeyMismatchError) {
      this.keys.presented(error.fingerprint);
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
