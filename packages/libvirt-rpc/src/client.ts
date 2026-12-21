import type { Duplex } from "node:stream";
import { assertKeepalive, Connection, type Logger } from "./connection";
import {
  type DomainEventOptions,
  type DomainEventPayloads,
  EventHub,
  type EventSubscription,
  type NetworkEventOptions,
  type NetworkEventPayloads,
  type NodeDeviceEventOptions,
  type NodeDeviceEventPayloads,
  type StoragePoolEventOptions,
  type StoragePoolEventPayloads,
  type SupportedDomainEventID,
  type SupportedNetworkEventID,
  type SupportedNodeDeviceEventID,
  type SupportedStoragePoolEventID,
} from "./events";
import {
  AuthenticationNotSupportedError,
  type ConnectionClosedError,
} from "./errors";
import { ConnectFlags } from "./generated/constants";
import {
  AuthType,
  type ProcedureTransport,
  RemoteCalls,
} from "./generated/protocol";
import { type AttemptOptions, withAttempt } from "./socket";

/** libvirt's internal VIR_DRV_FEATURE_PROGRAM_KEEPALIVE. */
const FEATURE_PROGRAM_KEEPALIVE = 10;

export interface KeepaliveOptions {
  /** Milliseconds of silence before the client pings the daemon. */
  interval: number;
  /** Unanswered pings before the connection is closed. */
  count: number;
}

export interface ConnectOptions extends AttemptOptions {
  /** The connection URI opened inside the daemon, such as `qemu:///system`. */
  uri: string;
  /**
   * Milliseconds for the whole connection attempt, from the transport's
   * connect through the libvirt handshake. Defaults to 20000; `Infinity`
   * waits without limit. When it passes, the attempt rejects with a
   * `ConnectionClosedError` whose cause is a `TimeoutError` and the
   * transport is closed. It does not limit the connection afterwards.
   */
  timeout?: number;
  /** Aborts the connection attempt; it rejects with the signal's reason. */
  signal?: AbortSignal;
  /** Opens the connection read-only (`VIR_CONNECT_RO`). */
  readOnly?: boolean;
  /** Defaults to `{ interval: 5000, count: 5 }`; `false` disables keepalive. */
  keepalive?: KeepaliveOptions | false;
  /** Receives protocol-level diagnostics. Never sees stream payloads. */
  logger?: Logger;
  /**
   * Logs every packet's header through `logger` at debug level: direction,
   * program, procedure, type, serial, status and length. Never payloads.
   * Off by default.
   */
  trace?: boolean;
}

const DEFAULT_KEEPALIVE: KeepaliveOptions = { interval: 5_000, count: 5 };

/** How long `close()` waits for the daemon to answer CONNECT_CLOSE. */
const CLOSE_TIMEOUT = 2_000;

/** Calls that `connect()`, `close()` and the event subscriptions own. */
type HandshakeCalls =
  | "authList"
  | "authPolkit"
  | "connectOpen"
  | "connectClose"
  | "connectDomainEventCallbackRegisterAny"
  | "connectDomainEventCallbackDeregisterAny"
  | "connectNetworkEventRegisterAny"
  | "connectNetworkEventDeregisterAny"
  | "connectNodeDeviceEventRegisterAny"
  | "connectNodeDeviceEventDeregisterAny"
  | "connectStoragePoolEventRegisterAny"
  | "connectStoragePoolEventDeregisterAny";

/**
 * The generated calls without the ones above: they stay on the runtime
 * object, but calling them directly would corrupt the connection state.
 */
const ClientCalls = RemoteCalls as new (
  transport: ProcedureTransport,
) => Omit<RemoteCalls, HandshakeCalls>;

/**
 * A connection to a libvirt daemon with one typed method per allowlisted
 * procedure. Calls may overlap; replies are matched by serial.
 *
 * Aborting a call through its `signal` only stops waiting: the protocol
 * cannot cancel a call, so the daemon still completes the operation.
 * Reconcile state afterwards instead of assuming nothing happened.
 */
export class LibvirtClient extends ClientCalls {
  /** The daemon's library version, `major * 1_000_000 + minor * 1_000 + release`. */
  readonly libVersion: number;
  /** Resolves with the error that ended the connection, whatever the cause. */
  readonly closed: Promise<ConnectionClosedError>;
  readonly #connection: Connection;
  readonly #events: EventHub;
  readonly #calls: RemoteCalls;
  #closing: Promise<void> | null = null;

  constructor(connection: Connection, libVersion: number, logger?: Logger) {
    super(connection);
    this.#connection = connection;
    this.#calls = new RemoteCalls(connection);
    this.libVersion = libVersion;
    this.closed = connection.closed;
    this.#events = new EventHub(connection, logger);
  }

  /**
   * Subscribes to one domain event ID, optionally for one domain. Resolves
   * once the daemon has registered the callback, so no event sent after
   * that is missed. Subscriptions with the same event ID and filter share
   * one daemon callback; the last one to end deregisters it. Ends with the
   * connection's `ConnectionClosedError` when the connection is lost.
   */
  domainEvents<K extends SupportedDomainEventID>(
    eventID: K,
    options?: DomainEventOptions,
  ): Promise<EventSubscription<DomainEventPayloads[K]>> {
    return this.#events.domain(eventID, options);
  }

  /** Subscribes to one network event ID; see `domainEvents`. */
  networkEvents<K extends SupportedNetworkEventID>(
    eventID: K,
    options?: NetworkEventOptions,
  ): Promise<EventSubscription<NetworkEventPayloads[K]>> {
    return this.#events.network(eventID, options);
  }

  /** Subscribes to one storage pool event ID; see `domainEvents`. */
  storagePoolEvents<K extends SupportedStoragePoolEventID>(
    eventID: K,
    options?: StoragePoolEventOptions,
  ): Promise<EventSubscription<StoragePoolEventPayloads[K]>> {
    return this.#events.storagePool(eventID, options);
  }

  /**
   * Subscribes to one node device event ID, optionally for one device by
   * name; see `domainEvents`.
   */
  nodeDeviceEvents<K extends SupportedNodeDeviceEventID>(
    eventID: K,
    options?: NodeDeviceEventOptions,
  ): Promise<EventSubscription<NodeDeviceEventPayloads[K]>> {
    return this.#events.nodeDevice(eventID, options);
  }

  /**
   * Sends CONNECT_CLOSE, then releases the transport. Does not wait longer
   * than a couple of seconds for the daemon's answer, which cannot arrive
   * while a download holds the transport paused or the daemon is silent.
   * Safe to call twice.
   */
  close(): Promise<void> {
    this.#closing ??= this.#sendClose();
    return this.#closing;
  }

  async #sendClose(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, CLOSE_TIMEOUT);
    });
    try {
      await Promise.race([
        this.#calls.connectClose().catch(() => undefined),
        this.closed,
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
      this.#connection.shutdown();
    }
  }
}

/**
 * Runs the libvirt handshake over an already connected byte stream and
 * returns the client. Unix sockets, TLS and SSH all end up here. The
 * handshake is bounded by `options.timeout` and `options.signal`; when it
 * fails, the stream is destroyed.
 */
export async function connect(
  duplex: Duplex,
  options: ConnectOptions,
): Promise<LibvirtClient> {
  try {
    return await withAttempt("libvirt handshake", options, (signal) =>
      handshake(duplex, options, signal),
    );
  } catch (error) {
    duplex.destroy();
    throw error;
  }
}

/**
 * The handshake itself. Stops waiting and shuts the connection down when
 * `signal` aborts.
 */
export async function handshake(
  duplex: Duplex,
  options: ConnectOptions,
  signal: AbortSignal,
): Promise<LibvirtClient> {
  const connection = new Connection(duplex, {
    logger: options.logger,
    trace: options.trace,
  });
  const calls = new RemoteCalls(connection);
  const onAbort = () => connection.shutdown();
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    if (signal.aborted) throw signal.reason;
    return await openSession(connection, calls, options);
  } catch (error) {
    connection.shutdown();
    throw signal.aborted ? signal.reason : error;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

async function openSession(
  connection: Connection,
  calls: RemoteCalls,
  options: ConnectOptions,
): Promise<LibvirtClient> {
  const keepalive =
    options.keepalive === false
      ? null
      : (options.keepalive ?? DEFAULT_KEEPALIVE);
  if (keepalive !== null) assertKeepalive(keepalive.interval, keepalive.count);
  // Same order as libvirt's remote driver: authenticate, probe keepalive, open.
  await authenticate(calls);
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
  return new LibvirtClient(connection, Number(libVer), options.logger);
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
