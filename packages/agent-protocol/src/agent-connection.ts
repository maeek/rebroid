import { randomUUID } from "node:crypto";
import {
  type ClientHttp2Session,
  type ClientHttp2Stream,
  type IncomingHttpHeaders,
} from "node:http2";
import type { Duplex, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { TLSSocket } from "node:tls";
import { setImmediate as nextTurn } from "node:timers/promises";
import { z } from "zod";
import { duplexOf, reset, watchChunks } from "./byte-streams";
import { type Channel, clientSession } from "./connection";
import {
  MAX_FEED_BYTES_PER_MINUTE,
  MAX_JOINING_BYTES,
  MAX_LINE_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_OVERHEAD_BYTES_PER_MINUTE,
  MAX_STREAM_INPUT_BYTES,
  MAX_UNREAD_BYTES,
  MIN_LINE_COST_BYTES,
} from "./limits";
import {
  encodeMessage,
  MessageBuffer,
  parseMessage,
  readStream,
} from "./messages";
import { MinuteLimit } from "./minute-limit";
import { StreamSlots } from "./stream-slots";
import { AgentLinkError, OperationFailedError } from "./types";

const OVERHEAD_CHECK_MS = 1_000;
const NEWLINE = 0x0a;
/** How much of a feed is read before the event loop gets its turn. */
const FEED_COST_PER_TURN = 64 * 1024;

const failureSchema = z.object({
  error: z
    .object({ type: z.string(), message: z.string() })
    .catchall(z.string().nullable()),
});
const successSchema = z.object({ result: z.unknown().optional() });
/** The agent's clock, between the years 2020 and 2100. */
const clockSchema = z
  .string()
  .regex(/^\d{13}$/)
  .transform(Number)
  .pipe(z.number().min(Date.UTC(2020)).max(Date.UTC(2100)));

export interface Limits {
  deadlineMs?: number;
  signal?: AbortSignal;
  /** Default: `MAX_MESSAGE_BYTES`. */
  maxReplyBytes?: number;
}

/** What the connections of one host may send together, so that a new connection does not start over. */
export class HostTraffic {
  readonly feed = new MinuteLimit(MAX_FEED_BYTES_PER_MINUTE);
  readonly overhead = new MinuteLimit(MAX_OVERHEAD_BYTES_PER_MINUTE);
}

/** When a call must be over. Its wait for a place counts as well. */
const endOf = ({ deadlineMs = Infinity }: Limits): number =>
  performance.now() + deadlineMs;

/** Settles as `work` does, unless the deadline or the caller's abort comes first and resets the stream. */
const bounded = <Result>(
  stream: ClientHttp2Stream,
  endsAtMs: number,
  signal: AbortSignal | undefined,
  work: Promise<Result>,
): Promise<Result> =>
  new Promise((resolve, reject) => {
    const settle = (finish: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      finish();
    };
    const give = (error: unknown) => {
      settle(() => reject(error as Error));
      reset(stream);
    };
    const onAbort = () => give(signal?.reason);
    const timer =
      endsAtMs === Infinity
        ? undefined
        : setTimeout(
            () => give(new AgentLinkError("timeout")),
            endsAtMs - performance.now(),
          );
    signal?.addEventListener("abort", onAbort, { once: true });
    work.then((result) => settle(() => resolve(result)), give);
    if (signal?.aborted) onAbort();
  });

const statusOf = (headers: IncomingHttpHeaders): number =>
  Number(headers[":status"]);

const responseOf = (stream: ClientHttp2Stream): Promise<IncomingHttpHeaders> =>
  new Promise((resolve, reject) => {
    stream.once("response", resolve);
    stream.once("close", () => reject(new AgentLinkError("lost")));
  });

/** Optional arguments the caller left out are not sent. */
const withoutTrailingAbsent = (args: readonly unknown[]): unknown[] => {
  const sent = [...args];
  while (sent.length > 0 && sent.at(-1) === undefined) sent.pop();
  return sent;
};

const inputHeader = (args: readonly unknown[]): Record<string, string> => {
  const input = encodeMessage(
    withoutTrailingAbsent(args),
    MAX_STREAM_INPUT_BYTES,
  );
  if (!input) throw new AgentLinkError("rejected");
  return { "rebroid-input": input.toString("base64url") };
};

/** A feed's line that is no usable JSON reaches the reader as `undefined`, which no frame is. */
const usableOrAbsent = (line: Buffer): unknown => {
  try {
    return parseMessage(line);
  } catch {
    return undefined;
  }
};

/** One HTTP/2 connection of an agent. It limits what the agent can make this process read. */
export class AgentConnection {
  readonly session: ClientHttp2Session;
  readonly #slots: StreamSlots;
  #unreadBytes = 0;
  /** The last reply waiting to be parsed. */
  #turn: Promise<unknown> = Promise.resolve();
  /** What arrived for replies, lines and streams. */
  #contentBytes = 0;
  /** The part of the other bytes that was checked. */
  #checkedOverhead: number;
  #isLetIn = false;
  #hasMisbehaved = false;

  constructor(
    readonly socket: TLSSocket,
    channel: Channel,
    private readonly traffic: HostTraffic,
    /** The agent went over a limit. Must end the connection. Called once. */
    private readonly onMisbehaved: () => void,
  ) {
    this.#checkedOverhead = socket.bytesRead;
    this.session = clientSession(socket, channel);
    this.#slots = new StreamSlots(this.session);
    const timer = setInterval(() => this.#checkOverhead(), OVERHEAD_CHECK_MS);
    timer.unref();
    this.session.once("close", () => {
      clearInterval(timer);
      this.#checkOverhead();
    });
  }

  /** From now on what it sends counts for its host, and no longer for itself alone. */
  letIn(): void {
    this.#isLetIn = true;
  }

  get isOpen(): boolean {
    return !this.session.closed && !this.session.destroyed;
  }

  async call(
    name: string,
    args: readonly unknown[],
    limits: Limits,
  ): Promise<{ result: unknown; offsetMs: number }> {
    limits.signal?.throwIfAborted();
    const input = encodeMessage(withoutTrailingAbsent(args), MAX_MESSAGE_BYTES);
    if (!input) throw new AgentLinkError("rejected");
    const endsAtMs = endOf(limits);
    const stream = await this.#open(name, endsAtMs, limits.signal);
    stream.end(input);
    return bounded(
      stream,
      endsAtMs,
      limits.signal,
      this.#reply(stream, limits.maxReplyBytes),
    );
  }

  async openDuplex(
    name: string,
    args: readonly unknown[],
    limits: Limits,
  ): Promise<Duplex> {
    limits.signal?.throwIfAborted();
    const header = inputHeader(args);
    const endsAtMs = endOf(limits);
    const stream = await this.#open(name, endsAtMs, limits.signal, header);
    return bounded(
      stream,
      endsAtMs,
      limits.signal,
      responseOf(stream).then(async (headers) => {
        if (statusOf(headers) === 200) {
          const duplex = duplexOf(stream);
          // Nothing takes more input then.
          duplex.once("end", () => duplex.end());
          return duplex;
        }
        await this.#read(stream, headers);
        throw new AgentLinkError("unusable");
      }),
    );
  }

  async upload(
    name: string,
    args: readonly unknown[],
    body: Readable,
    limits: Limits,
  ): Promise<void> {
    limits.signal?.throwIfAborted();
    const header = inputHeader(args);
    const endsAtMs = endOf(limits);
    let opened: ClientHttp2Stream | undefined;
    let bodyError: unknown;
    body.once("error", (error) => {
      // Otherwise the pipeline only passes on that the stream ended.
      if (!opened?.closed) bodyError = error;
    });
    const stream = await this.#open(name, endsAtMs, limits.signal, header);
    opened = stream;
    pipeline(body, stream).catch(() => {
      // The reply decides, and it can come before the whole body was sent.
    });
    try {
      await bounded(stream, endsAtMs, limits.signal, this.#reply(stream));
    } catch (error) {
      throw bodyError ?? error;
    } finally {
      reset(stream);
    }
  }

  watch(
    name: string,
    handlers: { frame(frame: unknown): void; closed(): void },
  ): () => void {
    let stopped = false;
    let stream: ClientHttp2Stream | undefined;
    const read = async () => {
      stream = await this.#open(name, Infinity);
      if (stopped) return;
      stream.end();
      const headers = await responseOf(stream);
      if (statusOf(headers) !== 200) return;
      await this.#readLines(stream, (line) => {
        if (!stopped) handlers.frame(line);
      });
    };
    const finish = () => {
      if (stream) reset(stream);
      if (!stopped) handlers.closed();
    };
    read().then(finish, finish);
    return () => {
      stopped = true;
      if (stream) reset(stream);
    };
  }

  /** Opens a stream once there is a place for it. */
  async #open(
    name: string,
    endsAtMs: number,
    signal?: AbortSignal,
    header: Record<string, string> = {},
  ): Promise<ClientHttp2Stream> {
    if (!this.isOpen) throw new AgentLinkError("not-connected");
    await this.#slots.take(endsAtMs, signal);
    // It can close in between. Then the place is of no use to anyone.
    if (!this.isOpen) throw new AgentLinkError("not-connected");
    const stream = this.session.request(
      {
        ":method": "POST",
        ":path": `/v1/${name}`,
        "rebroid-call": randomUUID(),
        ...header,
      },
      { endStream: false },
    );
    this.#slots.freeAfter(stream);
    // `close` says the same, and that is what everything here listens to.
    stream.on("error", () => undefined);
    watchChunks(stream, (length) => {
      this.#contentBytes += length;
    });
    return stream;
  }

  async #reply(
    stream: ClientHttp2Stream,
    maxBytes?: number,
  ): Promise<{ result: unknown; offsetMs: number }> {
    return this.#read(stream, await responseOf(stream), maxBytes);
  }

  /** Reads a finished operation's reply. Throws what the operation or the link failed with. */
  async #read(
    stream: ClientHttp2Stream,
    headers: IncomingHttpHeaders,
    maxBytes = MAX_MESSAGE_BYTES,
  ): Promise<{ result: unknown; offsetMs: number }> {
    const receivedAtMs = Date.now();
    const status = statusOf(headers);
    if (status === 404) throw new AgentLinkError("unsupported");
    if (status === 400 || status === 503) throw new AgentLinkError("rejected");
    if (status !== 200 && status !== 422) throw new AgentLinkError("unusable");
    const message = await this.#message(stream, maxBytes);
    if (status === 422) {
      const failure = failureSchema.safeParse(message);
      if (!failure.success) throw new AgentLinkError("unusable");
      throw new OperationFailedError(failure.data.error);
    }
    const success = successSchema.safeParse(message);
    const clock = clockSchema.safeParse(headers["rebroid-now"]);
    if (!success.success || !clock.success) {
      throw new AgentLinkError("unusable");
    }
    return { result: success.data.result, offsetMs: receivedAtMs - clock.data };
  }

  async #message(
    stream: ClientHttp2Stream,
    maxBytes: number,
  ): Promise<unknown> {
    const message = new MessageBuffer(maxBytes);
    let unread = 0;
    try {
      await readStream(stream, (chunk) => {
        unread += chunk.length;
        this.#unreadBytes += chunk.length;
        if (!message.append(chunk) || this.#unreadBytes > MAX_UNREAD_BYTES) {
          this.#misbehave();
          throw new AgentLinkError("unusable");
        }
      });
      // One reply per turn of the event loop, however many arrived together.
      this.#turn = this.#turn.then(() => nextTurn());
      await this.#turn;
      return parseMessage(message.take());
    } finally {
      this.#unreadBytes -= unread;
    }
  }

  async #readLines(
    stream: ClientHttp2Stream,
    frame: (line: unknown) => void,
  ): Promise<void> {
    const line = new MessageBuffer(MAX_LINE_BYTES);
    let readInTurn = 0;
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      let start = 0;
      while (start < chunk.length) {
        const newline = chunk.indexOf(NEWLINE, start);
        const end = newline < 0 ? chunk.length : newline;
        if (!line.append(chunk.subarray(start, end))) {
          this.#misbehave();
          return;
        }
        start = end + 1;
        if (newline < 0) break;
        const bytes = line.take();
        const cost = Math.max(bytes.length, MIN_LINE_COST_BYTES);
        if (!this.traffic.feed.take(cost)) {
          this.#misbehave();
          return;
        }
        frame(usableOrAbsent(bytes));
        readInTurn += cost;
        if (readInTurn >= FEED_COST_PER_TURN) {
          readInTurn = 0;
          await nextTurn();
        }
      }
    }
  }

  /**
   * Node ends a flood of some HTTP/2 frames, but not of all. Every frame that
   * carries no content shows here, as bytes that arrived for nothing.
   */
  #checkOverhead(): void {
    const overhead = this.socket.bytesRead - this.#contentBytes;
    const added = overhead - this.#checkedOverhead;
    if (this.#isLetIn) this.#checkedOverhead = overhead;
    const fits = this.#isLetIn
      ? this.traffic.overhead.take(added)
      : added <= MAX_JOINING_BYTES;
    if (!fits) this.#misbehave();
  }

  #misbehave(): void {
    if (this.#hasMisbehaved) return;
    this.#hasMisbehaved = true;
    this.onMisbehaved();
  }
}
