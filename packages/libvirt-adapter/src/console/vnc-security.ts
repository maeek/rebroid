import {
  RfbAuthenticationError,
  RfbRefusedError,
  RfbStreamClosedError,
  RfbUnsupportedSecurityError,
  upstreamSecurityHandshake,
} from '@rebroid/rfb';
import type { Duplex } from 'node:stream';
import { adapterLogger } from '../log';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { CONSOLE_CONNECT_DEADLINE_MS } from './connect-unix-socket';

const logger = adapterLogger('LibvirtConsole');

const deadline = Symbol('vnc-security-deadline');

/**
 * What a failed security phase is to the port's callers. The RFB error's
 * text never leaves: it may name what the server offered or said.
 */
const failureOf = (error: unknown): LibvirtAdapterError => {
  if (error instanceof RfbUnsupportedSecurityError) {
    return new LibvirtAdapterError(
      'Unsupported',
      'The VNC server needs an authentication the console does not support.',
      'console_auth_unsupported',
    );
  }
  // No password, or a wrong one: the host refused the authentication.
  if (error instanceof RfbAuthenticationError) {
    return new LibvirtAdapterError('Denied');
  }
  if (
    error instanceof RfbStreamClosedError ||
    error instanceof RfbRefusedError
  ) {
    return new LibvirtAdapterError('ConnectionLost');
  }
  return new LibvirtAdapterError('Failed');
};

/**
 * Runs the RFB version and security handshake (VNC Authentication when the
 * server asks for it) on a freshly opened VNC stream. Resolves with the
 * stream past SecurityResult; the password is not kept. On failure it
 * destroys the stream and rejects with the caller's signal's reason, or a
 * `LibvirtAdapterError`: `Timeout` after the 5 s deadline, `Unsupported` with
 * reason `console_auth_unsupported` for a security type the library does not
 * speak, `Denied` when the password is missing or wrong, `ConnectionLost`
 * when the server closed or refused, `Failed` for anything malformed.
 */
export const authenticateVnc = async (
  stream: Duplex,
  password: string | null,
  hostId: string,
  signal?: AbortSignal,
): Promise<void> => {
  const timer = new AbortController();
  const timeout = setTimeout(
    () => timer.abort(deadline),
    CONSOLE_CONNECT_DEADLINE_MS,
  );
  const combined = signal
    ? AbortSignal.any([signal, timer.signal])
    : timer.signal;
  // A failed write surfaces in the next read; an error event must not be left unhandled.
  stream.on('error', () => undefined);
  try {
    await upstreamSecurityHandshake(stream, {
      ...(password === null ? {} : { password }),
      signal: combined,
    });
  } catch (error) {
    stream.destroy();
    if (signal?.aborted) throw signal.reason;
    if (timer.signal.reason === deadline) {
      throw new LibvirtAdapterError('Timeout');
    }
    const failure = failureOf(error);
    logger.warn(
      `The VNC handshake on host ${hostId} failed: ${error instanceof Error ? error.name : 'unknown'} (${failure.kind})`,
    );
    throw failure;
  } finally {
    clearTimeout(timeout);
  }
};
