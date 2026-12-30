import {
  AuthenticationNotSupportedError,
  ConnectionClosedError,
  ErrorNumber,
  EventOverflowError,
  LibvirtError,
  ProtocolError,
  UnknownProcedureError,
} from '@rebroid/libvirt-rpc';
import {
  LibvirtAdapterError,
  type LibvirtErrorKind,
} from '../contracts/libvirt-error';

const notFound = new Set<number>([
  ErrorNumber.ERR_NO_DOMAIN,
  ErrorNumber.ERR_NO_NETWORK,
  ErrorNumber.ERR_NO_STORAGE_POOL,
  ErrorNumber.ERR_NO_STORAGE_VOL,
  ErrorNumber.ERR_NO_NODE_DEVICE,
  ErrorNumber.ERR_NO_INTERFACE,
  ErrorNumber.ERR_NO_DOMAIN_SNAPSHOT,
  ErrorNumber.ERR_NO_DOMAIN_METADATA,
  ErrorNumber.ERR_NO_SECRET,
]);

const invalidState = new Set<number>([
  ErrorNumber.ERR_OPERATION_INVALID,
  ErrorNumber.ERR_RESOURCE_BUSY,
  ErrorNumber.ERR_OPERATION_ABORTED,
  ErrorNumber.ERR_AGENT_UNRESPONSIVE,
  ErrorNumber.ERR_AGENT_UNSYNCED,
]);

const unsupported = new Set<number>([
  ErrorNumber.ERR_NO_SUPPORT,
  ErrorNumber.ERR_OPERATION_UNSUPPORTED,
  ErrorNumber.ERR_ARGUMENT_UNSUPPORTED,
  ErrorNumber.ERR_CONFIG_UNSUPPORTED,
]);

const denied = new Set<number>([
  ErrorNumber.ERR_AUTH_FAILED,
  ErrorNumber.ERR_AUTH_CANCELLED,
  ErrorNumber.ERR_AUTH_UNAVAILABLE,
  ErrorNumber.ERR_ACCESS_DENIED,
  ErrorNumber.ERR_OPERATION_DENIED,
]);

const timedOut = new Set<number>([ErrorNumber.ERR_OPERATION_TIMEOUT]);

const kindOfLibvirtCode = (code: number): LibvirtErrorKind => {
  if (notFound.has(code)) return 'NotFound';
  if (invalidState.has(code)) return 'InvalidState';
  if (unsupported.has(code)) return 'Unsupported';
  if (denied.has(code)) return 'Denied';
  if (timedOut.has(code)) return 'Timeout';
  return 'Failed';
};

/** The host runs libvirt without the driver of the call, such as the one for networks. */
export const isDriverMissing = (error: unknown): boolean =>
  error instanceof LibvirtError && error.code === ErrorNumber.ERR_NO_SUPPORT;

/** What libvirt says when it refuses the definition itself rather than failing to work. */
const rejectionCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_XML_ERROR,
  ErrorNumber.ERR_XML_DETAIL,
  ErrorNumber.ERR_XML_INVALID_SCHEMA,
  ErrorNumber.ERR_INVALID_ARG,
  ErrorNumber.ERR_CONFIG_UNSUPPORTED,
]);

/** libvirt refused the XML it was asked to define. */
export const isRejection = (error: unknown): boolean =>
  error instanceof LibvirtError && rejectionCodes.has(error.code);

/** The package gave up an attempt at its own `timeout`: a `TimeoutError` cause. */
export const isPackageTimeout = (error: unknown): boolean =>
  error instanceof ConnectionClosedError &&
  (error as { cause?: unknown }).cause instanceof DOMException &&
  ((error as { cause?: unknown }).cause as DOMException).name ===
    'TimeoutError';

/** The libvirt and transport errors a call can fail with, as an adapter error kind. */
export const libvirtErrorKind = (error: unknown): LibvirtErrorKind => {
  if (error instanceof LibvirtAdapterError) return error.kind;
  if (error instanceof UnknownProcedureError) return 'Unsupported';
  if (error instanceof LibvirtError) return kindOfLibvirtCode(error.code);
  if (error instanceof AuthenticationNotSupportedError) return 'Denied';
  if (isPackageTimeout(error)) return 'Timeout';
  if (
    error instanceof ConnectionClosedError ||
    error instanceof ProtocolError ||
    error instanceof EventOverflowError
  ) {
    return 'ConnectionLost';
  }
  return 'Failed';
};

/**
 * Maps whatever a libvirt call threw to the closed, safe error set. The raw
 * error is the caller's to log; the returned error carries only a fixed
 * message.
 */
export const mapLibvirtError = (error: unknown): LibvirtAdapterError =>
  error instanceof LibvirtAdapterError
    ? error
    : new LibvirtAdapterError(libvirtErrorKind(error));

/** Raw detail for the log only: never returned to a caller. */
export const rawErrorDetail = (error: unknown): string => {
  if (error instanceof LibvirtError) {
    return `${error.name} code=${error.code} domain=${error.domain}: ${error.message}`;
  }
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
};
