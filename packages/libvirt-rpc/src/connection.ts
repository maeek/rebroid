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
  KEEPALIVE_PROGRAM,
  KEEPALIVE_PROTOCOL_VERSION,
  KeepaliveProcedure,
  REMOTE_PROGRAM,
  REMOTE_PROTOCOL_VERSION,
} from "./generated/protocol";
import { XdrReader, XdrWriter } from "./xdr";

export interface LogEntry {
  level: "debug" | "warn";
  message: string;
}

export type Logger = (entry: LogEntry) => void;

/**
 * Receives REMOTE MESSAGE packets (events). Returns false for a packet it
 * does not handle, which the connection then ignores. Throwing closes the
 * connection as a protocol violation.
 */
export type MessageHandler = (procedure: number, payload: Buffer) => boolean;

interface PendingCall {
  readonly procedure: ProcedureInfo;
  /** Decodes the reply payload; throws on a malformed payload. */
  readonly decode: (payload: Buffer) => unknown;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

const MAX_SERIAL = 0xffffffff;

export class Connection implements ProcedureTransport {
  readonly closed: Promise<ConnectionClosedError>;
  readonly #duplex: Duplex;
  readonly #logger: Logger | undefined;
  readonly #decoder = new FrameDecoder();
  readonly #pending = new Map<number, PendingCall>();
  #serial = 0;
  #keepaliveTimer: NodeJS.Timeout | null = null;
  #receivedSinceTick = false;
  #closedError: ConnectionClosedError | null = null;
  #messageHandler: MessageHandler | null = null;
  #resolveClosed!: (error: ConnectionClosedError) => void;

  constructor(duplex: Duplex, logger?: Logger) {
    this.#duplex = duplex;
    this.#logger = logger;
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
  ): Promise<{ ret: R; stream: ProcedureStreams[K] }> {
    return Promise.reject(
      new Error(`${procedure.name}: stream procedures are not supported yet`),
    );
  }

  /**
   * Pings the daemon after each `interval` without incoming traffic and
   * closes the connection when `count` pings in a row go unanswered, as
   * libvirt's own keepalive does.
   */
  startKeepalive(interval: number, count: number): void {
    if (this.#closedError || this.#keepaliveTimer) return;
    let unanswered = 0;
    this.#keepaliveTimer = setInterval(() => {
      if (this.#receivedSinceTick) {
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

  /** Routes REMOTE MESSAGE packets to `handler`; there is one per connection. */
  setMessageHandler(handler: MessageHandler): void {
    this.#messageHandler = handler;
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
    const writer = new XdrWriter();
    try {
      encode(writer);
    } catch (error) {
      return Promise.reject(invalidArguments(procedure, error));
    }
    const serial = this.#nextSerial();
    let frame: Buffer;
    try {
      frame = encodeFrame(
        {
          prog: procedure.program,
          vers: procedure.version,
          proc: procedure.number,
          type: NetMessageType.CALL,
          serial,
          status: NetMessageStatus.OK,
        },
        writer.bytes(),
      );
    } catch (error) {
      return Promise.reject(invalidArguments(procedure, error));
    }
    return new Promise<R>((resolve, reject) => {
      const onAbort = (): void => {
        // The protocol cannot cancel a call: the daemon still completes it
        // and its late reply is dropped. Only the caller stops waiting.
        this.#pending.delete(serial);
        reject(signal?.reason);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.#pending.set(serial, {
        procedure,
        decode: (payload) => decodeWhole(payload, decode),
        resolve: (value) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(value as R);
        },
        reject: (error) => {
          signal?.removeEventListener("abort", onAbort);
          reject(error);
        },
      });
      this.#duplex.write(frame);
    });
  }

  #nextSerial(): number {
    this.#serial = this.#serial === MAX_SERIAL ? 1 : this.#serial + 1;
    return this.#serial;
  }

  #onData(chunk: Buffer): void {
    this.#receivedSinceTick = true;
    try {
      for (const frame of this.#decoder.push(chunk)) {
        if (this.#closedError) return;
        const { header, payload } = decodeFrame(frame);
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
        this.#log(
          "debug",
          `ignoring STREAM packet for serial ${header.serial} with no stream`,
        );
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
    this.#duplex.write(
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
      pending.reject(libvirtErrorFrom(error));
    } else {
      throw new ProtocolError(
        `reply for serial ${header.serial} has status ${header.status}`,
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
    this.#duplex.destroy();
    this.#resolveClosed(error);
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
