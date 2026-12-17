import { connectSsh } from '@rebroid/libvirt-rpc/ssh';
import {
  ConnectionClosedError,
  SshAuthenticationError,
  SshHostKeyMismatchError,
  type ConnectOptions,
  type LibvirtClient,
} from '@rebroid/libvirt-rpc';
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
}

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
  #pinned: string | null;

  constructor(
    private readonly host: LibvirtHost,
    private readonly deps: SshHostTransportDependencies,
  ) {
    this.#connect = deps.connect ?? connectSsh;
    this.#pinned = host.pinnedFingerprint;
  }

  async open(
    options: ConnectOptions,
    signal: AbortSignal,
  ): Promise<LibvirtClient> {
    const stored = await this.deps.storedKeys(this.host.id);
    const pending = this.#tryOpen(stored.pending);
    const current = pending === null ? this.#openCurrent(stored.current) : null;
    const probeKey = pending ?? current ?? this.#openCurrent(stored.current);
    const hostKey = this.#pinned ?? (await this.#pinFirstKey(probeKey, signal));
    if (pending !== null && stored.pending !== null) {
      // The new key replaces the old one with the first connect it makes.
      const client = await this.#tryConnect(pending, hostKey, options, signal);
      if (client !== null) {
        // A failed write leaves the key pending; the next connect promotes it.
        await this.deps
          .promote(this.host.id, stored.pending)
          .catch(() => undefined);
        return client;
      }
    }
    const key = current ?? this.#openCurrent(stored.current);
    return this.#connectWith(key, hostKey, options, signal);
  }

  /** Connects with a re-keyed key; null when the host does not accept it yet. */
  async #tryConnect(
    privateKey: string,
    hostKey: string,
    options: ConnectOptions,
    signal: AbortSignal,
  ): Promise<LibvirtClient | null> {
    try {
      return await this.#connectWith(privateKey, hostKey, options, signal);
    } catch (error) {
      if (error instanceof LibvirtAdapterError && error.kind === 'Denied') {
        return null;
      }
      throw error;
    }
  }

  async #connectWith(
    privateKey: string,
    hostKey: string,
    options: ConnectOptions,
    signal: AbortSignal,
  ): Promise<LibvirtClient> {
    try {
      return await this.#connect(this.#target(privateKey, hostKey), {
        ...options,
        signal,
      });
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

  #target(privateKey: string, hostKey: string) {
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
