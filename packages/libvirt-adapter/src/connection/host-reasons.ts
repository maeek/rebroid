import {
  AuthenticationNotSupportedError,
  ConnectionClosedError,
  LibvirtError,
  ProtocolError,
} from '@rebroid/libvirt-rpc';
import type { HostReasonCode, SafeReason } from '../contracts/libvirt-host';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { isPackageTimeout, libvirtErrorKind } from './error-mapping';

const messages: Readonly<Record<HostReasonCode, string>> = {
  'socket-missing': 'The libvirt socket was not found.',
  'permission-denied': 'Permission to use the libvirt socket was denied.',
  'connection-refused': 'The host refused the connection.',
  'connect-timeout': 'Connecting to the host timed out.',
  'connection-lost': 'The connection to the host was lost.',
  'authentication-failed': 'The host did not accept the credentials.',
  'version-unsupported': 'The host is older than Rebroid supports.',
  'protocol-error': 'The host sent an unexpected response.',
  'agent-disconnected': "The host's agent is not connected.",
  'agent-incompatible': "The host's agent does not work with this version.",
  'agent-link-unavailable': 'The connection for host agents is not available.',
  'host-key-changed': "The host's key changed.",
  key_unavailable: "The host's private key cannot be opened.",
  unknown: 'The host could not be reached.',
};

export const safeReason = (
  code: HostReasonCode,
  message: string = messages[code],
): SafeReason => ({ code, message });

/**
 * A connect attempt that failed in a way that decides the host's state. A
 * transport throws it to name the outcome itself; everything else is classified
 * from the error.
 */
export class HostConnectError extends Error {
  override name = 'HostConnectError';

  constructor(
    readonly state: 'unreachable' | 'unsupported' | 'host-key-changed',
    readonly reason: SafeReason,
    options?: ErrorOptions,
  ) {
    super(reason.message, options);
  }
}

/** The connect attempt ran out of its deadline. */
export class ConnectDeadlineError extends Error {
  override name = 'ConnectDeadlineError';

  constructor() {
    super('Connect deadline exceeded.');
  }
}

const errno = (error: unknown): string | undefined => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
};

/** The host state a failed connect attempt leads to, with a safe reason. */
export const classifyConnectFailure = (
  error: unknown,
): Pick<HostConnectError, 'state' | 'reason'> => {
  if (error instanceof HostConnectError) return error;
  const unreachable = (code: HostReasonCode) => ({
    state: 'unreachable' as const,
    reason: safeReason(code),
  });
  if (error instanceof ConnectDeadlineError)
    return unreachable('connect-timeout');
  if (error instanceof LibvirtAdapterError) {
    if (error.kind === 'Denied') return unreachable('authentication-failed');
    if (error.kind === 'Timeout') return unreachable('connect-timeout');
    return unreachable('connection-lost');
  }
  if (error instanceof AuthenticationNotSupportedError) {
    return unreachable('authentication-failed');
  }
  if (error instanceof LibvirtError) {
    return unreachable(
      libvirtErrorKind(error) === 'Denied'
        ? 'authentication-failed'
        : 'unknown',
    );
  }
  if (error instanceof ProtocolError) return unreachable('protocol-error');
  if (isPackageTimeout(error)) return unreachable('connect-timeout');
  if (error instanceof ConnectionClosedError)
    return unreachable('connection-lost');
  switch (errno(error)) {
    case 'ENOENT':
    case 'ENOTDIR':
      return unreachable('socket-missing');
    case 'EACCES':
    case 'EPERM':
      return unreachable('permission-denied');
    case 'ECONNREFUSED':
      return unreachable('connection-refused');
    case 'ETIMEDOUT':
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return unreachable('connect-timeout');
    case 'ECONNRESET':
    case 'EPIPE':
      return unreachable('connection-lost');
    default:
      return unreachable('unknown');
  }
};
