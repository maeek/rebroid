import { join } from 'node:path';
import {
  connectUnix,
  type ConnectOptions,
  type LibvirtClient,
} from '@rebroid/libvirt-rpc';
import { abortable } from './abortable';
import { ConnectDeadlineError } from './host-reasons';
import { productionVersionPolicy, type VersionPolicy } from './host-info';
/**
 * How one host is reached. The connection does everything else: deadlines, the
 * version gate, pools and reconnects. A transport only opens a handshaken
 * client.
 */
export interface HostTransport {
  /** The URI the daemon opens, for example `qemu:///system`. */
  readonly uri: string;
  readonly versionPolicy: VersionPolicy;
  /**
   * Opens a client with `options.uri` set to `uri`. `signal` aborts when the
   * attempt's deadline passes or the host stops. Pass it to the package's
   * connect call (`{ ...options, signal }`) so the socket is closed at once,
   * handshake included. A transport that cannot cancel may
   * ignore it: the caller closes a client that arrives late.
   * Throw a `HostConnectError` to decide the host's state yourself; any other
   * error is classified from its type or errno.
   */
  open(options: ConnectOptions, signal: AbortSignal): Promise<LibvirtClient>;
}

/** The remote-protocol socket in the mounted directory; monolithic and modular daemons both serve it. */
const LOCAL_SOCKET_NAME = 'libvirt-sock';

/** The libvirt socket of the machine this process runs on. */
export class LocalSocketTransport implements HostTransport {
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

/**
 * Runs `open` within `deadlineMs` and `signal`. What finishes opening after
 * the attempt gave up is closed.
 */
export const openWithin = <T extends { close(): Promise<void> }>(
  open: (signal: AbortSignal) => Promise<T>,
  deadlineMs: number,
  signal?: AbortSignal,
): Promise<T> => {
  const attempt = new AbortController();
  const timer = setTimeout(
    () => attempt.abort(new ConnectDeadlineError()),
    deadlineMs,
  );
  const onOuterAbort = () => attempt.abort(signal?.reason);
  if (signal?.aborted) onOuterAbort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });
  return abortable(open(attempt.signal), attempt.signal, (late) => {
    void late.close().catch(() => undefined);
  }).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  });
};

/** Opens a client through `transport` within `deadlineMs` and `signal`. */
export const openClient = (
  transport: HostTransport,
  options: Omit<ConnectOptions, 'uri'>,
  deadlineMs: number,
  signal?: AbortSignal,
): Promise<LibvirtClient> =>
  openWithin(
    // The deadline and abort signal bound the attempt, so the package's own
    // 20 s connect timeout is off: its timeout error would hide ours.
    (attempt) =>
      transport.open(
        { timeout: Infinity, ...options, uri: transport.uri },
        attempt,
      ),
    deadlineMs,
    signal,
  );
