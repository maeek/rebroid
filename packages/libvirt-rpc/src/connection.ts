// One libvirt RPC connection over any Duplex: framing, serials, the pending
// call map, dispatch of incoming packets, abort, keepalive and close.
import type { Duplex } from "node:stream";
import {
  ConnectionClosedError,
  libvirtErrorFrom,
  ProtocolError,
} from "./errors";
import { decodeFrame, encodeFrame, FrameDecoder } from "./framing";
import {
  type CallOptions,
  decodeNetMessageError,
  type NetMessageHeader,
  NetMessageStatus,
  NetMessageType,
  type ProcedureInfo,
  type ProcedureStreams,
  type ProcedureTransport,
  type StreamCallOptions,
  KEEPALIVE_PROGRAM,
  KEEPALIVE_PROTOCOL_VERSION,
  KeepaliveProcedure,
  REMOTE_PROGRAM,
  REMOTE_PROTOCOL_VERSION,
} from "./generated/protocol";
import { callOpened } from "./open-calls";
import { openStream, type StreamChannel, type StreamSink } from "./streams";
import { XdrReader, XdrWriter } from "./xdr";

export interface LogEntry {
  level: "debug" | "warn";
  message: string;
}

export type Logger = (entry: LogEntry) => void;

export interface ConnectionOptions {
  logger?: Logger;
  /** Logs every packet's header (never its payload) at debug level. */
  trace?: boolean;
}

/**
 * Receives REMOTE MESSAGE packets (events). Returns false for a packet it
 * does not handle, which the connection then ignores. Throwing closes the
 * connection as a protocol violation.
 */
export type MessageHandler = (procedure: number, payload: Buffer) => boolean;

interface PendingCall {
  readonly procedure: ProcedureInfo;
  /** Set once the caller gave up; the call waits only for the daemon's reply. */
  abandoned: boolean;
  /** Decodes the reply payload; throws on a malformed payload. */
  readonly decode: (payload: Buffer) => unknown;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

interface OpenStream {
  readonly procedure: ProcedureInfo;
  readonly sink: StreamSink;
}

const MAX_SERIAL = 0xffffffff;
/** The longest delay a Node timer takes; larger ones fire after 1 ms. */
const MAX_TIMER_DELAY = 2 ** 31 - 1;

/** Throws a RangeError unless `interval` is a usable timer delay and `count` a positive integer. */
export function assertKeepalive(interval: number, count: number): void {
  if (
    !Number.isFinite(interval) ||
    interval <= 0 ||
    interval > MAX_TIMER_DELAY
  ) {
    throw new RangeError(
      `keepalive interval must be between 1 and ${MAX_TIMER_DELAY} milliseconds, not ${interval}`,
    );
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError(
      `keepalive count must be a positive integer, not ${count}`,
    );
  }
}

export class Connection implements ProcedureTransport {
  readonly closed: Promise<ConnectionClosedError>;
  readonly #duplex: Duplex;
  readonly #logger: Logger | undefined;
  readonly #trace: boolean;
  readonly #decoder = new FrameDecoder();
  readonly #pending = new Map<number, PendingCall>();
  readonly #streams = new Map<number, OpenStream>();
  #subscribed: () => boolean = () => false;
  /** Streams whose reader is behind; the transport stays paused for them. */
  readonly #pausedBy = new Set<number>();
  #serial = 0;
  #keepaliveTimer: NodeJS.Timeout | null = null;
  #receivedSinceTick = false;
  #closedError: ConnectionClosedError | null = null;
  #messageHandler: MessageHandler | null = null;
  #resolveClosed!: (error: ConnectionClosedError) => void;

  constructor(duplex: Duplex, options: ConnectionOptions = {}) {
    this.#duplex = duplex;
    this.#logger = options.logger;
    this.#trace = options.trace === true && options.logger !== undefined;
    this.closed = new Promise((resolve) => {
      this.#resolveClosed = resolve;
    });
    duplex.on("data", (chunk: Buffer) => this.#onData(chunk));
    duplex.on("end", () =>
      this.#fail(
        new ConnectionClosedError(
          "socket-closed",
          "libvirt daemon closed the connection",
        ),
      ),
    );
    duplex.on("close", () =>
      this.#fail(
        new ConnectionClosedError("socket-closed", "libvirt connection closed"),
      ),
    );
    duplex.on("error", (error) =>
      this.#fail(
        new ConnectionClosedError(
          "socket-closed",
          `libvirt connection failed: ${error.message}`,
          { cause: error },
        ),
      ),
    );
  }

  call<R>(
    procedure: ProcedureInfo & { readonly stream: "none" },
    encode: (writer: XdrWriter) => void,
    decode: (reader: XdrReader) => R,
    options?: CallOptions,
  ): Promise<R> {
    return this.#request(procedure, encode, decode, options);
  }

  callStream<R, K extends keyof ProcedureStreams>(
    procedure: ProcedureInfo & { readonly stream: K },
    encode: (writer: XdrWriter) => void,
    decode: (reader: XdrReader) => R,
    options?: StreamCallOptions,
  ): Promise<{ ret: R; stream: ProcedureStreams[K] }> {
    if (this.#closedError) return Promise.reject(this.#closedError);
    const signal = options?.signal;
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (
      procedure.stream === "read" &&
      options?.allowSharedConnection !== true &&
      this.#inUse()
    ) {
      return Promise.reject(
        new Error(
          `${procedure.name}: a read stream pauses the whole connection while its reader is behind; open it on a dedicated connection or pass allowSharedConnection`,
        ),
      );
    }
    let call: { serial: number; frame: Buffer };
    try {
      call = this.#prepareCall(procedure, encode);
    } catch (error) {
      return Promise.reject(error);
    }
    const { serial, frame } = call;
    // Registered before the call goes out, so no packet for it is missed.
    const { stream, sink } = openStream(
      procedure.stream,
      this.#streamChannel(procedure, serial),
    );
    this.#streams.set(serial, { procedure, sink });
    return this.#send(serial, frame, signal, {
      procedure,
      decode: (payload) => ({ ret: decodeWhole(payload, decode), stream }),
      // The daemon opened the stream anyway, so it has to be aborted there too.
      dropped: () => stream.destroy(),
      // The daemon never opened the stream; nobody holds it yet.
      failed: () => this.#releaseStream(serial),
    });
  }

  /**
   * Pings the daemon after each `interval` without incoming traffic and
   * closes the connection when `count` pings in a row go unanswered, as
   * libvirt's own keepalive does. While a stream's reader is behind, the
   * socket is paused and the daemon's replies cannot arrive, so the check is
   * suspended until reading resumes. The daemon counts every packet from the
   * client as liveness (virkeepalive.c) and drops a silent client, so the
   * paused client keeps sending pings that nothing waits for.
   */
  startKeepalive(interval: number, count: number): void {
    assertKeepalive(interval, count);
    if (this.#closedError || this.#keepaliveTimer) return;
    let unanswered = 0;
    this.#keepaliveTimer = setInterval(() => {
      if (this.#pausedBy.size > 0) {
        unanswered = 0;
        this.#sendKeepalive(KeepaliveProcedure.PING);
      } else if (this.#receivedSinceTick) {
        this.#receivedSinceTick = false;
        unanswered = 0;
      } else if (unanswered >= count) {
        this.#fail(
          new ConnectionClosedError(
            "keepalive-timeout",
            `libvirt daemon did not answer ${count} keepalive pings`,
          ),
        );
      } else {
        unanswered += 1;
        this.#sendKeepalive(KeepaliveProcedure.PING);
      }
    }, interval);
    this.#keepaliveTimer.unref();
  }

  /**
   * Routes REMOTE MESSAGE packets to `handler`; there is one per connection.
   * `subscribed` reports live subscriptions, which a read stream would stall.
   */
  setMessageHandler(
    handler: MessageHandler,
    subscribed: () => boolean = () => false,
  ): void {
    this.#messageHandler = handler;
    this.#subscribed = subscribed;
  }

  /** Fails every pending call with a local-close error and ends the transport. */
  shutdown(): void {
    this.#fail(
      new ConnectionClosedError("local-close", "libvirt connection closed"),
    );
  }

  #request<R>(
    procedure: ProcedureInfo,
    encode: (writer: XdrWriter) => void,
    decode: (reader: XdrReader) => R,
    options: CallOptions | undefined,
  ): Promise<R> {
    if (this.#closedError) return Promise.reject(this.#closedError);
    const signal = options?.signal;
    if (signal?.aborted) return Promise.reject(signal.reason);
    let call: { serial: number; frame: Buffer };
    try {
      call = this.#prepareCall(procedure, encode);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.#send(call.serial, call.frame, signal, {
      procedure,
      decode: (payload) => decodeWhole(payload, decode),
    });
  }

  /**
   * Sends a call and settles with its reply. The protocol cannot cancel a
   * call, so an aborted one rejects at once and stays pending until the daemon
   * answers; the late reply is dropped.
   */
  #send<T>(
    serial: number,
    frame: Buffer,
    signal: AbortSignal | undefined,
    call: {
      procedure: ProcedureInfo;
      decode: (payload: Buffer) => T;
      /** Runs instead of resolving when the caller already gave up. */
      dropped?: () => void;
      failed?: () => void;
    },
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const answered = callOpened(signal);
      const pending: PendingCall = {
        procedure: call.procedure,
        abandoned: false,
        decode: call.decode,
        resolve: (value) => {
          signal?.removeEventListener("abort", onAbort);
          if (pending.abandoned) call.dropped?.();
          else resolve(value as T);
          answered();
        },
        reject: (error) => {
          signal?.removeEventListener("abort", onAbort);
          call.failed?.();
          reject(error);
          answered();
        },
      };
      const onAbort = (): void => {
        pending.abandoned = true;
        reject(signal?.reason);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.#pending.set(serial, pending);
      this.#write(frame);
    });
  }

  /**
   * Whether other work shares the connection: calls, streams or events. An
   * abandoned call has nobody left who waits for it.
   */
  #inUse(): boolean {
    return (
      [...this.#pending.values()].some((call) => !call.abandoned) ||
      this.#streams.size > 0 ||
      this.#subscribed()
    );
  }

  /** Encodes a CALL frame; bad arguments throw a RangeError and use no serial. */
  #prepareCall(
    procedure: ProcedureInfo,
    encode: (writer: XdrWriter) => void,
  ): { serial: number; frame: Buffer } {
    const writer = new XdrWriter();
    try {
      encode(writer);
    } catch (error) {
      throw invalidArguments(procedure, error);
    }
    const header = {
      prog: procedure.program,
      vers: procedure.version,
      proc: procedure.number,
      type: NetMessageType.CALL,
      serial: this.#serial === MAX_SERIAL ? 1 : this.#serial + 1,
      status: NetMessageStatus.OK,
    };
    let frame: Buffer;
    try {
      frame = encodeFrame(header, writer.bytes());
    } catch (error) {
      throw invalidArguments(procedure, error);
    }
    this.#serial = header.serial;
    return { serial: header.serial, frame };
  }

  #streamChannel(procedure: ProcedureInfo, serial: number): StreamChannel {
    return {
      send: (status, data) => {
        if (this.#closedError) return true;
        return this.#write(
          encodeFrame(
            {
              prog: procedure.program,
              vers: procedure.version,
              proc: procedure.number,
              type: NetMessageType.STREAM,
              serial,
              status,
            },
            data,
          ),
        );
      },
      onceDrain: (listener) => this.#duplex.once("drain", listener),
      pauseReading: () => {
        // Until the reply arrives the stream is not in the caller's hands,
        // and pausing would hold back that reply.
        if (!this.#streams.has(serial) || this.#pending.has(serial)) return;
        this.#pausedBy.add(serial);
        this.#duplex.pause();
      },
      resumeReading: () => this.#resumeReadingFor(serial),
    };
  }

  #resumeReadingFor(serial: number): void {
    if (!this.#pausedBy.delete(serial) || this.#pausedBy.size > 0) return;
    // The pause counts as traffic, so the first interval after it sends nothing.
    this.#receivedSinceTick = true;
    if (!this.#closedError) this.#duplex.resume();
  }

  /** Forgets a stream the daemon has closed or never opened. */
  #releaseStream(serial: number): void {
    this.#streams.delete(serial);
    this.#resumeReadingFor(serial);
  }

  #onData(chunk: Buffer): void {
    this.#receivedSinceTick = true;
    try {
      for (const frame of this.#decoder.push(chunk)) {
        if (this.#closedError) return;
        const { header, payload } = decodeFrame(frame);
        if (this.#trace) this.#tracePacket("rx", header, frame.length);
        this.#dispatch(header, payload);
      }
    } catch (error) {
      this.#protocolViolation(error);
    }
  }

  #dispatch(header: NetMessageHeader, payload: Buffer): void {
    if (header.prog === KEEPALIVE_PROGRAM) {
      this.#dispatchKeepalive(header);
      return;
    }
    if (header.prog !== REMOTE_PROGRAM) {
      this.#log("debug", `ignoring packet for program ${header.prog}`);
      return;
    }
    if (header.vers !== REMOTE_PROTOCOL_VERSION) {
      throw new ProtocolError(
        `unsupported remote protocol version ${header.vers}`,
      );
    }
    switch (header.type) {
      case NetMessageType.REPLY:
        this.#dispatchReply(header, payload);
        return;
      case NetMessageType.MESSAGE:
        if (this.#messageHandler?.(header.proc, payload)) return;
        this.#log(
          "debug",
          `ignoring MESSAGE for procedure ${header.proc} with no subscriber`,
        );
        return;
      case NetMessageType.STREAM:
        this.#dispatchStream(header, payload);
        return;
      default:
        // CALL, the *_WITH_FDS types and STREAM_HOLE are never valid here:
        // this client sends no file descriptors and no sparse streams.
        throw new ProtocolError(
          `unexpected message type ${header.type} from the daemon`,
        );
    }
  }

  #dispatchKeepalive(header: NetMessageHeader): void {
    if (
      header.vers !== KEEPALIVE_PROTOCOL_VERSION ||
      header.type !== NetMessageType.MESSAGE
    ) {
      throw new ProtocolError(
        `invalid keepalive packet (version ${header.vers}, type ${header.type})`,
      );
    }
    if (header.proc === KeepaliveProcedure.PING) {
      this.#sendKeepalive(KeepaliveProcedure.PONG);
    }
  }

  #sendKeepalive(procedure: number): void {
    this.#write(
      encodeFrame({
        prog: KEEPALIVE_PROGRAM,
        vers: KEEPALIVE_PROTOCOL_VERSION,
        proc: procedure,
        type: NetMessageType.MESSAGE,
        serial: 0,
        status: NetMessageStatus.OK,
      }),
    );
  }

  #dispatchReply(header: NetMessageHeader, payload: Buffer): void {
    const pending = this.#pending.get(header.serial);
    if (pending === undefined) {
      this.#log(
        "debug",
        `dropping reply for serial ${header.serial} with no pending call`,
      );
      return;
    }
    if (
      header.prog !== pending.procedure.program ||
      header.proc !== pending.procedure.number
    ) {
      throw new ProtocolError(
        `reply for serial ${header.serial} names procedure ${header.proc}, not ${pending.procedure.name}`,
      );
    }
    if (header.status === NetMessageStatus.OK) {
      const value = pending.decode(payload);
      this.#pending.delete(header.serial);
      pending.resolve(value);
    } else if (header.status === NetMessageStatus.ERROR) {
      const error = decodeWhole(payload, decodeNetMessageError);
      this.#pending.delete(header.serial);
      pending.reject(libvirtErrorFrom(error, pending.procedure.number));
    } else {
      throw new ProtocolError(
        `reply for serial ${header.serial} has status ${header.status}`,
      );
    }
  }

  #dispatchStream(header: NetMessageHeader, payload: Buffer): void {
    const { serial } = header;
    const open = this.#streams.get(serial);
    if (open === undefined) {
      this.#log(
        "debug",
        `dropping STREAM packet for serial ${serial} with no stream`,
      );
      return;
    }
    // libvirt queues read-stream data ahead of the call's reply; anything
    // else has to wait for the reply.
    const early =
      this.#pending.has(serial) && header.status !== NetMessageStatus.CONTINUE;
    if (header.proc !== open.procedure.number || early) {
      throw new ProtocolError(
        `unexpected STREAM packet for serial ${serial} (procedure ${header.proc})`,
      );
    }
    if (header.status === NetMessageStatus.CONTINUE) {
      if (payload.length === 0) open.sink.eof();
      else open.sink.data(payload);
    } else if (header.status === NetMessageStatus.OK) {
      this.#releaseStream(serial);
      open.sink.confirmed();
    } else if (header.status === NetMessageStatus.ERROR) {
      const error = libvirtErrorFrom(
        decodeWhole(payload, decodeNetMessageError),
      );
      this.#releaseStream(serial);
      open.sink.failed(error);
    } else {
      throw new ProtocolError(
        `STREAM packet for serial ${serial} has status ${header.status}`,
      );
    }
  }

  #protocolViolation(cause: unknown): void {
    const error =
      cause instanceof ProtocolError
        ? cause
        : new ProtocolError(
            cause instanceof Error ? cause.message : String(cause),
            { cause },
          );
    this.#log("warn", `closing libvirt connection: ${error.message}`);
    this.#fail(
      new ConnectionClosedError(
        "protocol-violation",
        `libvirt protocol violation: ${error.message}`,
        { cause: error },
      ),
    );
  }

  #fail(error: ConnectionClosedError): void {
    if (this.#closedError) return;
    this.#closedError = error;
    if (this.#keepaliveTimer) clearInterval(this.#keepaliveTimer);
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
    const streams = [...this.#streams.values()];
    this.#streams.clear();
    for (const open of streams) open.sink.failed(error);
    this.#duplex.destroy();
    this.#resolveClosed(error);
  }

  #write(frame: Buffer): boolean {
    if (this.#trace)
      this.#tracePacket("tx", decodeFrame(frame).header, frame.length);
    return this.#duplex.write(frame);
  }

  /** Header fields only: payloads may carry guest data and never reach the log. */
  #tracePacket(
    direction: "tx" | "rx",
    header: NetMessageHeader,
    length: number,
  ): void {
    this.#log(
      "debug",
      `${direction} program=0x${header.prog.toString(16)} procedure=${header.proc} type=${header.type} serial=${header.serial} status=${header.status} length=${length}`,
    );
  }

  #log(level: LogEntry["level"], message: string): void {
    this.#logger?.({ level, message });
  }
}

function decodeWhole<R>(payload: Buffer, decode: (reader: XdrReader) => R): R {
  const reader = new XdrReader(payload);
  const value = decode(reader);
  reader.done();
  return value;
}

function invalidArguments(
  procedure: ProcedureInfo,
  error: unknown,
): RangeError {
  const reason = error instanceof Error ? error.message : String(error);
  return new RangeError(`${procedure.name}: ${reason}`, { cause: error });
}
