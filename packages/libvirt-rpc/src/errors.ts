import { ErrorDomain, ErrorNumber } from "./generated/constants";
import type {
  NetMessageDomain,
  NetMessageError,
  NetMessageNetwork,
} from "./generated/protocol";

/**
 * An error reported by the daemon, with every field of libvirt's
 * `remote_error`. `code` is a `virErrorNumber` (see `ErrorNumber`) and
 * `domain` a `virErrorDomain` (see `ErrorDomain`). The message is passed
 * through as libvirt sent it.
 */
export class LibvirtError extends Error {
  override name = "LibvirtError";
  readonly code: number;
  readonly domain: number;
  readonly level: number;
  readonly dom: NetMessageDomain;
  readonly net: NetMessageNetwork;
  readonly str1: string | null;
  readonly str2: string | null;
  readonly str3: string | null;
  readonly int1: number;
  readonly int2: number;

  constructor(error: NetMessageError) {
    super(error.message ?? `libvirt error ${error.code}`);
    this.code = error.code;
    this.domain = error.domain;
    this.level = error.level;
    this.dom = error.dom;
    this.net = error.net;
    this.str1 = error.str1;
    this.str2 = error.str2;
    this.str3 = error.str3;
    this.int1 = error.int1;
    this.int2 = error.int2;
  }
}

/** The daemon does not know the procedure, usually because it is older. */
export class UnknownProcedureError extends LibvirtError {
  override name = "UnknownProcedureError";
}

/**
 * `procedure` is the number of the call the error answers. The daemon words
 * "unknown procedure: N" in its own locale, so an RPC error is recognised by
 * naming that number rather than by its English text.
 */
export function libvirtErrorFrom(
  error: NetMessageError,
  procedure?: number,
): LibvirtError {
  const unknownProcedure =
    procedure !== undefined &&
    error.code === ErrorNumber.ERR_RPC &&
    error.domain === ErrorDomain.RPC &&
    new RegExp(`(?<!\\d)${procedure}(?!\\d)`).test(error.message ?? "");
  return unknownProcedure
    ? new UnknownProcedureError(error)
    : new LibvirtError(error);
}

/** The daemon sent something that is not valid libvirt RPC. Closes the connection. */
export class ProtocolError extends Error {
  override name = "ProtocolError";
}

/**
 * A console or channel stream buffered more unread output than its limit,
 * so the client destroyed it and aborted it on the daemon. Console output
 * cannot be paused: libvirt has no per-stream flow control.
 */
export class StreamOverflowError extends Error {
  override name = "StreamOverflowError";
  /** The buffer limit in bytes that was exceeded. */
  readonly limit: number;

  constructor(limit: number) {
    super(
      `more than ${limit} bytes of stream output buffered; the stream was destroyed`,
    );
    this.limit = limit;
  }
}

export type ConnectionClosedReason =
  "socket-closed" | "keepalive-timeout" | "protocol-violation" | "local-close";

/**
 * The connection is gone. Every pending call fails with the same instance,
 * which `client.closed` also resolves to.
 */
export class ConnectionClosedError extends Error {
  override name = "ConnectionClosedError";
  readonly reason: ConnectionClosedReason;

  constructor(
    reason: ConnectionClosedReason,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.reason = reason;
  }
}

/** The daemon offers only authentication methods this client does not implement (SASL). */
export class AuthenticationNotSupportedError extends Error {
  override name = "AuthenticationNotSupportedError";
  /** The `AuthType` values the daemon offered. */
  readonly offered: readonly number[];

  constructor(offered: readonly number[]) {
    super(
      `libvirt daemon offers only unsupported authentication (types ${offered.join(", ")}); SASL is not implemented`,
    );
    this.offered = offered;
  }
}

/**
 * The SSH server presented a host key other than the pinned one. Raised
 * before the client authenticates, so no credentials were sent.
 */
export class SshHostKeyMismatchError extends Error {
  override name = "SshHostKeyMismatchError";
  /** The presented key's OpenSSH fingerprint (`SHA256:...`). */
  readonly fingerprint: string;

  constructor(fingerprint: string) {
    super(`ssh host key ${fingerprint} does not match the pinned host key`);
    this.fingerprint = fingerprint;
  }
}

/** The SSH server rejected the client's key. */
export class SshAuthenticationError extends Error {
  override name = "SshAuthenticationError";

  constructor(username: string, options?: ErrorOptions) {
    super(`ssh server rejected the key for user ${username}`, options);
  }
}

/**
 * The SSH server refused to open a channel to a Unix socket or a TCP port,
 * for instance because `port-forwarding` is missing from the key's
 * `authorized_keys` options or `sshd_config` forbids the forwarding. `reason`
 * is the RFC 4254 reason code: 1 administratively prohibited, 2 connect failed
 * (the target is missing or refuses the connection), 3 unknown channel type,
 * 4 resource shortage. The server's own description is dropped.
 */
export class SshChannelRefusedError extends Error {
  override name = "SshChannelRefusedError";
  /** The SSH_OPEN_* reason code from the server. */
  readonly reason: number;

  constructor(reason: number) {
    super(`ssh server refused the channel (reason code ${reason})`);
    this.reason = reason;
  }
}

/**
 * The consumer fell behind: more events arrived between `next()` calls than
 * the subscription buffers. The iterator ends after the buffered events;
 * subscribe again and reconcile, since events were dropped.
 */
export class EventOverflowError extends Error {
  override name = "EventOverflowError";
  /** The buffer limit that was exceeded. */
  readonly limit: number;

  constructor(limit: number) {
    super(`more than ${limit} libvirt events buffered; the subscription ended`);
    this.limit = limit;
  }
}
