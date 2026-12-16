// libvirt data streams as Node streams. The connection routes STREAM packets
// for a serial to a StreamSink; the stream answers through a StreamChannel.
//
// Protocol (libvirt's virnetclientstream.c and remote_daemon_stream.c):
//   CONTINUE + data   a chunk, either way; an empty CONTINUE is read EOF
//   OK                from the client: finish; from the daemon: confirms a
//                     finish or an abort and ends the stream
//   ERROR             from the client: abort; from the daemon: the stream
//                     failed, with a remote_error payload
import { Readable, Writable } from "node:stream";
import { NetMessageStatus, type ProcedureStreams } from "./generated/protocol";
import { ProtocolError } from "./errors";

/** Largest data payload the client sends in one STREAM packet. */
export const STREAM_CHUNK_SIZE = 256 * 1024;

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

/** Open until the client finishes or aborts, then waiting for the daemon. */
type StreamState = "open" | "finishing" | "aborting" | "closed";

/** Sends `chunk` as CONTINUE packets of at most STREAM_CHUNK_SIZE bytes. */
function sendChunks(
  channel: StreamChannel,
  chunk: Buffer,
  callback: (error?: Error | null) => void,
): void {
  let offset = 0;
  const next = (): void => {
    while (offset < chunk.length) {
      const part = chunk.subarray(offset, offset + STREAM_CHUNK_SIZE);
      offset += part.length;
      if (!channel.send(NetMessageStatus.CONTINUE, part)) {
        channel.onceDrain(next);
        return;
      }
    }
    callback();
  };
  next();
}

/** A volume upload. `end()` completes once the daemon confirms the finish. */
class UploadStream extends Writable {
  readonly #channel: StreamChannel;
  #state: StreamState = "open";
  #finish: ((error?: Error | null) => void) | null = null;
  readonly #sink: StreamSink = {
    data: () => {
      throw new ProtocolError("the daemon sent data on an upload stream");
    },
    // The daemon saw its end hang up; its error or our finish follows.
    eof: () => {},
    confirmed: () => this.#confirmed(),
    failed: (error) => this.#failed(error),
  };

  constructor(channel: StreamChannel) {
    super();
    this.#channel = channel;
  }

  static open(channel: StreamChannel): StreamEndpoint<Writable> {
    const stream = new UploadStream(channel);
    return { stream, sink: stream.#sink };
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    sendChunks(this.#channel, chunk, callback);
  }

  override _final(callback: (error?: Error | null) => void): void {
    this.#state = "finishing";
    this.#finish = callback;
    this.#channel.send(NetMessageStatus.OK);
  }

  override _destroy(
    error: Error | null,
    callback: (error?: Error | null) => void,
  ): void {
    if (this.#state === "open") {
      this.#state = "aborting";
      this.#channel.send(NetMessageStatus.ERROR);
    }
    callback(error);
  }

  #confirmed(): void {
    const finish = this.#finish;
    this.#state = "closed";
    this.#finish = null;
    finish?.();
  }

  #failed(error: Error): void {
    const finish = this.#finish;
    const state = this.#state;
    this.#state = "closed";
    this.#finish = null;
    if (finish) finish(error);
    else if (state !== "aborting") this.destroy(error);
  }
}

/**
 * A volume download. It ends once the daemon confirms the finish that the
 * client sends after the daemon's read EOF.
 */
class DownloadStream extends Readable {
  readonly #channel: StreamChannel;
  #state: StreamState = "open";
  readonly #sink: StreamSink = {
    data: (chunk) => this.#data(chunk),
    eof: () => this.#eof(),
    confirmed: () => this.#confirmed(),
    failed: (error) => this.#failed(error),
  };

  constructor(channel: StreamChannel) {
    super();
    this.#channel = channel;
  }

  static open(channel: StreamChannel): StreamEndpoint<Readable> {
    const stream = new DownloadStream(channel);
    return { stream, sink: stream.#sink };
  }

  override _read(): void {
    this.#channel.resumeReading();
  }

  override _destroy(
    error: Error | null,
    callback: (error?: Error | null) => void,
  ): void {
    this.#channel.resumeReading();
    if (this.#state === "open") this.#channel.send(NetMessageStatus.ERROR);
    // Data still in flight and the daemon's confirmation are dropped.
    if (this.#state !== "closed") this.#state = "aborting";
    callback(error);
  }

  #data(chunk: Buffer): void {
    if (this.#state === "open" && !this.push(chunk)) {
      this.#channel.pauseReading();
    }
  }

  #eof(): void {
    if (this.#state !== "open") return;
    this.#state = "finishing";
    this.#channel.send(NetMessageStatus.OK);
  }

  #confirmed(): void {
    const state = this.#state;
    this.#state = "closed";
    if (state === "finishing") this.push(null);
  }

  #failed(error: Error): void {
    const state = this.#state;
    this.#state = "closed";
    if (state !== "aborting") this.destroy(error);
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
      throw new Error(`${kind} streams are not supported yet`);
  }
}
