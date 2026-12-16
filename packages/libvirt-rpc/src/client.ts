import type { Duplex } from "node:stream";
import { Connection, type Logger } from "./connection";
import {
  AuthenticationNotSupportedError,
  type ConnectionClosedError,
} from "./errors";
import { ConnectFlags } from "./generated/constants";
import { AuthType, RemoteCalls } from "./generated/protocol";

/** libvirt's internal VIR_DRV_FEATURE_PROGRAM_KEEPALIVE. */
const FEATURE_PROGRAM_KEEPALIVE = 10;

export interface KeepaliveOptions {
  /** Milliseconds of silence before the client pings the daemon. */
  interval: number;
  /** Unanswered pings before the connection is closed. */
  count: number;
}

export interface ConnectOptions {
  /** The connection URI opened inside the daemon, such as `qemu:///system`. */
  uri: string;
  /** Opens the connection read-only (`VIR_CONNECT_RO`). */
  readOnly?: boolean;
  /** Defaults to `{ interval: 5000, count: 5 }`; `false` disables keepalive. */
  keepalive?: KeepaliveOptions | false;
  /** Receives protocol-level diagnostics. Never sees stream payloads. */
  logger?: Logger;
}

const DEFAULT_KEEPALIVE: KeepaliveOptions = { interval: 5_000, count: 5 };

/**
 * A connection to a libvirt daemon with one typed method per allowlisted
 * procedure. Calls may overlap; replies are matched by serial.
 *
 * Aborting a call through its `signal` only stops waiting: the protocol
 * cannot cancel a call, so the daemon still completes the operation.
 * Reconcile state afterwards instead of assuming nothing happened.
 */
export class LibvirtClient extends RemoteCalls {
  /** The daemon's library version, `major * 1_000_000 + minor * 1_000 + release`. */
  readonly libVersion: number;
  /** Resolves with the error that ended the connection, whatever the cause. */
  readonly closed: Promise<ConnectionClosedError>;
  readonly #connection: Connection;
  #closing: Promise<void> | null = null;

  constructor(connection: Connection, libVersion: number) {
    super(connection);
    this.#connection = connection;
    this.libVersion = libVersion;
    this.closed = connection.closed;
  }

  /** Sends CONNECT_CLOSE, then releases the transport. Safe to call twice. */
  close(): Promise<void> {
    this.#closing ??= this.connectClose()
      .catch(() => undefined)
      .then(() => this.#connection.shutdown());
    return this.#closing;
  }
}

/**
 * Runs the libvirt handshake over an already connected byte stream and
 * returns the client. Unix sockets, TLS and SSH all end up here.
 */
export async function connect(
  duplex: Duplex,
  options: ConnectOptions,
): Promise<LibvirtClient> {
  const connection = new Connection(duplex, options.logger);
  const calls = new RemoteCalls(connection);
  try {
    // Same order as libvirt's remote driver: authenticate, probe keepalive, open.
    await authenticate(calls);
    const keepalive =
      options.keepalive === false
        ? null
        : (options.keepalive ?? DEFAULT_KEEPALIVE);
    const daemonKeepalive =
      keepalive !== null &&
      (
        await calls.connectSupportsFeature({
          feature: FEATURE_PROGRAM_KEEPALIVE,
        })
      ).supported !== 0;
    await calls.connectOpen({
      name: options.uri,
      flags: options.readOnly ? ConnectFlags.RO : 0,
    });
    const { libVer } = await calls.connectGetLibVersion();
    if (keepalive !== null && daemonKeepalive) {
      connection.startKeepalive(keepalive.interval, keepalive.count);
    }
    return new LibvirtClient(connection, Number(libVer));
  } catch (error) {
    connection.shutdown();
    throw error;
  }
}

async function authenticate(calls: RemoteCalls): Promise<void> {
  const { types } = await calls.authList();
  if (types.length === 0 || types.includes(AuthType.NONE)) return;
  if (types.includes(AuthType.POLKIT)) {
    await calls.authPolkit();
    return;
  }
  throw new AuthenticationNotSupportedError(types);
}
