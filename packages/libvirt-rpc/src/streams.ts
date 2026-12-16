// libvirt data streams as Node streams. The connection routes STREAM packets
// for a serial to a StreamSink; the stream answers through a StreamChannel.
//
// Protocol (libvirt's virnetclientstream.c and remote_daemon_stream.c):
//   CONTINUE + data   a chunk, either way; an empty CONTINUE is read EOF
//   OK                from the client: finish; from the daemon: confirms a
//                     finish or an abort and ends the stream
//   ERROR             from the client: abort; from the daemon: the stream
//                     failed, with a remote_error payload
import { Duplex, Readable, Writable } from "node:stream";
import { NetMessageStatus, type ProcedureStreams } from "./generated/protocol";
import { ProtocolError, StreamOverflowError } from "./errors";

/** Largest data payload the client sends in one STREAM packet. */
const STREAM_CHUNK_SIZE = 256 * 1024;

/** Unread console output beyond which the stream is destroyed. */
const CONSOLE_BUFFER_LIMIT = 4 * 1024 * 1024;

/** What a stream needs from its connection. */
export interface StreamChannel {
  /** Sends one STREAM packet; false when the transport asks for a drain. */
  send(status: number, data?: Buffer): boolean;
  /** Calls `listener` once the transport drains. */
  onceDrain(listener: () => void): void;
  /**
   * Stops reading the transport, which stalls every packet on the
   * connection, until `resumeReading()`. libvirt has no per-stream flow
   * control, so this is the only way to bound a download's memory.
   */
  pauseReading(): void;
  resumeReading(): void;
}

/**
 * What the connection delivers to a stream. `confirmed` and `failed` end
 * the stream; the connection forgets it afterwards.
 */
export interface StreamSink {
  data(chunk: Buffer): void;
  eof(): void;
  confirmed(): void;
  failed(error: Error): void;
}

type Callback = (error?: Error | null) => void;

/**
 * The protocol state of one stream, shared by the upload, download and
 * console classes. "finishing" and "aborting" wait for the daemon's answer.
 */
class StreamControl {
  readonly #channel: StreamChannel;
  readonly #fail: (error: Error) => void;
  #state: "open" | "finishing" | "aborting" | "closed" = "open";
  #error: Error | null = null;
  #finished: Callback | null = null;

  /** `fail` destroys the owning stream with a daemon or connection error. */
  constructor(channel: StreamChannel, fail: (error: Error) => void) {
    this.#channel = channel;
    this.#fail = fail;
  }

  get open(): boolean {
    return this.#state === "open";
  }

  /** Whether daemon data is still wanted: not after an abort or the end. */
  get receiving(): boolean {
    return this.#state === "open" || this.#state === "finishing";
  }

  /** Sends `chunk` as CONTINUE packets of at most STREAM_CHUNK_SIZE bytes. */
  write(chunk: Buffer, callback: Callback): void {
    if (this.#state !== "open") {
      callback(this.#error ?? new Error("the libvirt stream is closed"));
      return;
    }
    let offset = 0;
    const next = (): void => {
      // A drain can arrive after the stream was destroyed or finished.
      if (this.#state !== "open") {
        callback(this.#error ?? new Error("the libvirt stream is closed"));
        return;
      }
      while (offset < chunk.length) {
        const part = chunk.subarray(offset, offset + STREAM_CHUNK_SIZE);
        offset += part.length;
        if (!this.#channel.send(NetMessageStatus.CONTINUE, part)) {
          this.#channel.onceDrain(next);
          return;
        }
      }
      callback();
    };
    next();
  }

  /** Sends the finish; `finished` runs when the daemon confirms or fails it. */
  finish(finished: Callback): void {
    if (this.#state !== "open") {
      finished(this.#state === "closed" ? this.#error : null);
      return;
    }
    this.#state = "finishing";
    this.#finished = finished;
    this.#channel.send(NetMessageStatus.OK);
  }

  /** Aborts on the daemon; whatever it still sends for the stream is dropped. */
  abort(): void {
    if (this.#state === "open") this.#channel.send(NetMessageStatus.ERROR);
    if (this.#state !== "closed") this.#state = "aborting";
  }

  confirmed(): void {
    const finished = this.#finished;
    this.#state = "closed";
    this.#finished = null;
    finished?.();
  }

  failed(error: Error): void {
    const finished = this.#finished;
    const state = this.#state;
    this.#state = "closed";
    this.#error = error;
    this.#finished = null;
    if (finished) finished(error);
    else if (state !== "aborting") {
      // Errors can arrive in the same read as the call's reply, before the
      // caller has the stream; give it a turn to attach its handlers.
      setImmediate(() => this.#fail(error));
    }
  }
}

/** A volume upload. `end()` completes once the daemon confirms the finish. */
class UploadStream extends Writable {
  readonly #control: StreamControl;
  readonly #sink: StreamSink;

  constructor(channel: StreamChannel) {
    super();
    const control = new StreamControl(channel, (error) => this.destroy(error));
    this.#control = control;
    this.#sink = {
      data: () => {
        throw new ProtocolError("the daemon sent data on an upload stream");
      },
      // The daemon's end hung up; its error or our finish follows.
      eof: () => {},
      confirmed: () => control.confirmed(),
      failed: (error) => control.failed(error),
    };
  }

  static open(channel: StreamChannel): StreamEndpoint<Writable> {
    const stream = new UploadStream(channel);
    return { stream, sink: stream.#sink };
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: Callback,
  ): void {
    this.#control.write(chunk, callback);
  }

  override _final(callback: Callback): void {
    this.#control.finish(callback);
  }

  override _destroy(error: Error | null, callback: Callback): void {
    this.#control.abort();
    callback(error);
  }
}

/**
 * A volume download. When the daemon signals EOF the client finishes, and
 * the stream ends once the daemon confirms.
 */
class DownloadStream extends Readable {
  readonly #channel: StreamChannel;
  readonly #control: StreamControl;
  readonly #sink: StreamSink;

  constructor(channel: StreamChannel) {
    super();
    const control = new StreamControl(channel, (error) => this.destroy(error));
    this.#channel = channel;
    this.#control = control;
    this.#sink = {
      data: (chunk) => {
        if (control.receiving && !this.push(chunk)) channel.pauseReading();
      },
      eof: () =>
        control.finish((error) => {
          if (error) this.destroy(error);
          else this.push(null);
        }),
      confirmed: () => control.confirmed(),
      failed: (error) => control.failed(error),
    };
  }

  static open(channel: StreamChannel): StreamEndpoint<Readable> {
    const stream = new DownloadStream(channel);
    return { stream, sink: stream.#sink };
  }

  override _read(): void {
    this.#channel.resumeReading();
  }

  override _destroy(error: Error | null, callback: Callback): void {
    this.#channel.resumeReading();
    this.#control.abort();
    callback(error);
  }
}

/**
 * A console or channel: data flows both ways. Reading never pauses the
 * transport, so console output is buffered until read, up to
 * CONSOLE_BUFFER_LIMIT bytes; beyond that the stream is destroyed with a
 * StreamOverflowError. The stream ends both
 * ways after a finish from either side: `end()` from the caller, or EOF
 * when the guest side hangs up.
 */
class ConsoleStream extends Duplex {
  readonly #control: StreamControl;
  readonly #sink: StreamSink;

  constructor(channel: StreamChannel) {
    super();
    const control = new StreamControl(channel, (error) => this.destroy(error));
    this.#control = control;
    this.#sink = {
      data: (chunk) => {
        if (!control.receiving) return;
        this.push(chunk);
        if (this.readableLength > CONSOLE_BUFFER_LIMIT) {
          this.destroy(new StreamOverflowError(CONSOLE_BUFFER_LIMIT));
        }
      },
      eof: () => {
        if (!control.open) return;
        control.finish((error) => {
          if (error) {
            this.destroy(error);
            return;
          }
          this.push(null);
          this.end();
        });
      },
      confirmed: () => control.confirmed(),
      failed: (error) => control.failed(error),
    };
  }

  static open(channel: StreamChannel): StreamEndpoint<Duplex> {
    const stream = new ConsoleStream(channel);
    return { stream, sink: stream.#sink };
  }

  override _read(): void {}

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: Callback,
  ): void {
    this.#control.write(chunk, callback);
  }

  override _final(callback: Callback): void {
    const wasOpen = this.#control.open;
    this.#control.finish((error) => {
      callback(error);
      if (!error && wasOpen) this.push(null);
    });
  }

  override _destroy(error: Error | null, callback: Callback): void {
    this.#control.abort();
    callback(error);
  }
}

export interface StreamEndpoint<S> {
  readonly stream: S;
  readonly sink: StreamSink;
}

/** Creates the Node stream for a stream procedure of kind `kind`. */
export function openStream<K extends keyof ProcedureStreams>(
  kind: K,
  channel: StreamChannel,
): StreamEndpoint<ProcedureStreams[K]> {
  switch (kind) {
    case "write":
      return UploadStream.open(channel) as StreamEndpoint<ProcedureStreams[K]>;
    case "read":
      return DownloadStream.open(channel) as StreamEndpoint<
        ProcedureStreams[K]
      >;
    default:
      return ConsoleStream.open(channel) as StreamEndpoint<ProcedureStreams[K]>;
  }
}
