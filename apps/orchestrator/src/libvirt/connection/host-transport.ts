import { join } from 'node:path';
import {
  connectUnix,
  type ConnectOptions,
  type LibvirtClient,
} from '@rebroid/libvirt-rpc';
import type { SshSession } from '@rebroid/libvirt-rpc/ssh';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { abortable } from './abortable';
import { ConnectDeadlineError } from './host-reasons';
import { productionVersionPolicy, type VersionPolicy } from './host-info';
import {
  SshHostTransport,
  type SshHostTransportDependencies,
} from './ssh-host-transport';

/**
 * How one host is reached. The connection manager does everything else:
 * deadlines, the version gate, pools and reconnects. A transport only opens a
 * handshaken client, so a new way to reach a host (SSH) is one more
 * implementation and nothing in the pool or the state machine changes.
 */
export interface HostTransport {
  /** The URI the daemon opens, for example `qemu:///system`. */
  readonly uri: string;
  readonly versionPolicy: VersionPolicy;
  /**
   * Opens a client with `options.uri` set to `uri`. `signal` aborts when the
   * attempt's deadline passes or the host stops. Pass it to the package's
   * connect call (`{ ...options, signal }`) so the socket or SSH session is
   * closed at once, handshake included. A transport that cannot cancel may
   * ignore it: the caller closes a client that arrives late.
   * Throw a `HostConnectError` to decide the host's state yourself (for
   * example `host-key-changed`); any other error is classified from its
   * type or errno.
   */
  open(options: ConnectOptions, signal: AbortSignal): Promise<LibvirtClient>;
  /**
   * Opens an SSH session without a command, for console channels, with the
   * same key, pin and error mapping as `open`. Only SSH transports have one.
   */
  openSession?(signal: AbortSignal): Promise<SshSession>;
  /** An admin asked for an attempt now: forget what makes later attempts wait, such as a key the host rejected. */
  retryNow?(): void;
}

/** Builds the transport for a host record. Bound to `LIBVIRT_HOST_TRANSPORTS`. */
export type HostTransportFactory = (host: LibvirtHost) => HostTransport;

/** Injection token for the transport factory: the local socket and SSH hosts. */
export const LIBVIRT_HOST_TRANSPORTS = Symbol('LIBVIRT_HOST_TRANSPORTS');

/** The remote-protocol socket in the mounted directory; monolithic and modular daemons both serve it. */
const LOCAL_SOCKET_NAME = 'libvirt-sock';

class LocalSocketTransport implements HostTransport {
  readonly uri = 'qemu:///system';
  readonly versionPolicy = productionVersionPolicy;

  constructor(private readonly socketDir: string) {}

  open(options: ConnectOptions, signal: AbortSignal): Promise<LibvirtClient> {
    return connectUnix(join(this.socketDir, LOCAL_SOCKET_NAME), {
      ...options,
      signal,
    });
  }
}

export const defaultHostTransports =
  (
    socketDir: string,
    ssh: SshHostTransportDependencies,
  ): HostTransportFactory =>
  (host) => {
    if (host.kind === 'local') return new LocalSocketTransport(socketDir);
    return new SshHostTransport(host, ssh);
  };

/**
 * Opens a client through `transport` within `deadlineMs` and `signal`. A
 * client that finishes opening after the attempt gave up is closed.
 */
export const openClient = (
  transport: HostTransport,
  options: Omit<ConnectOptions, 'uri'>,
  deadlineMs: number,
  signal?: AbortSignal,
): Promise<LibvirtClient> => {
  const attempt = new AbortController();
  const timer = setTimeout(
    () => attempt.abort(new ConnectDeadlineError()),
    deadlineMs,
  );
  const onOuterAbort = () => attempt.abort(signal?.reason);
  if (signal?.aborted) onOuterAbort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });
  // The deadline and abort signal above bound the attempt, so the package's
  // own 20 s connect timeout is off: its timeout error would hide ours.
  const opening = transport.open(
    { timeout: Infinity, ...options, uri: transport.uri },
    attempt.signal,
  );
  return abortable(opening, attempt.signal, (client) => {
    void client.close().catch(() => undefined);
  }).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  });
};
