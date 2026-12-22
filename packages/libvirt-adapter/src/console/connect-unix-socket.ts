import { connect, type Socket } from 'node:net';
import { LibvirtAdapterError } from '../contracts/libvirt-error';

/** The deadline for connecting to a VNC socket. */
export const CONSOLE_CONNECT_DEADLINE_MS = 5_000;

const failureOf = (error: NodeJS.ErrnoException): LibvirtAdapterError => {
  // A permission refusal is the host saying no; a missing or refusing socket is a lost connection.
  if (error.code === 'EACCES' || error.code === 'EPERM') {
    return new LibvirtAdapterError('Denied');
  }
  return new LibvirtAdapterError('ConnectionLost');
};

/**
 * Connects to a Unix socket within `deadlineMs`. Rejects with
 * `ConnectionLost` (missing or refused), `Denied` (permissions), `Timeout`,
 * or the signal's reason. The raw errno stays with the caller's log through
 * `cause`.
 */
export const connectUnixSocket = (
  path: string,
  deadlineMs: number,
  signal?: AbortSignal,
): Promise<Socket> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const socket = connect({ path });
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      socket.removeListener('error', onError);
      socket.removeListener('connect', onConnect);
      settle();
    };
    const fail = (error: unknown) => {
      socket.destroy();
      finish(() => reject(error));
    };
    const onError = (error: NodeJS.ErrnoException) => {
      const mapped = failureOf(error);
      mapped.cause = error;
      fail(mapped);
    };
    const onConnect = () => finish(() => resolve(socket));
    const onAbort = () => fail(signal?.reason);
    const timer = setTimeout(
      () => fail(new LibvirtAdapterError('Timeout')),
      deadlineMs,
    );
    socket.once('error', onError);
    socket.once('connect', onConnect);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
