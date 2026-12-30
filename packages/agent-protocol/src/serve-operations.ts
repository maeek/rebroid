import {
  type IncomingHttpHeaders,
  type ServerHttp2Session,
  type ServerHttp2Stream,
} from "node:http2";
import { bodyOf, duplexOf, reset } from "./byte-streams";
import {
  MAX_DESCRIPTION_BYTES,
  MAX_FEED_BACKLOG_BYTES,
  MAX_HELLO_BYTES,
  MAX_LINE_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_STREAM_INPUT_BYTES,
} from "./limits";
import type { MergedServices } from "./merge-services";
import {
  encodeMessage,
  MessageBuffer,
  parseMessage,
  readStream,
} from "./messages";
import type { AgentHello, AgentLog, ServedOperation } from "./types";

const CALL_ID = /^[0-9a-f-]{36}$/;
const PATH = "/v1/";
export const HELLO = "agent.hello";
export const DESCRIBE = "agent.describe";

type Operation<Kind extends ServedOperation["kind"]> = Extract<
  ServedOperation,
  { kind: Kind }
>;

/** The operation did not run. */
class RefusedCall extends Error {
  constructor(readonly status: 400 | 404 | 503) {
    super(`The call was refused with ${status}.`);
  }
}

/** Work that outlives the connection it came from, shared by all of an agent's connections. */
export interface AgentWork {
  /** Aborts when the agent stops: no new operations, and feeds and consoles end. */
  readonly stopping: AbortSignal;
  /** Changes and uploads that have not finished. */
  readonly running: Set<Promise<void>>;
}

/**
 * Sends the whole reply. The request's body may be unread then; the caller
 * resets the stream. Doing it here would drop a reply that is not sent yet.
 */
const respondWith = (
  stream: ServerHttp2Stream,
  status: number,
  body: Buffer | null,
): void => {
  if (stream.destroyed || stream.closed) return;
  stream.respond({
    ":status": status,
    "rebroid-now": String(Date.now()),
  });
  stream.end(body ?? undefined);
  // Node resets a stream whose body nobody read right after the reply. A busy
  // orchestrator reads both at once and takes the reply for one cut off.
  if (stream.readableFlowing === null) stream.resume();
};

const parseInput = (operation: ServedOperation, bytes: Buffer): unknown[] => {
  if (operation.kind === "feed") return [];
  try {
    const input = operation.input.safeParse(parseMessage(bytes));
    if (input.success) return input.data;
  } catch {
    // Not JSON, or too many values.
  }
  throw new RefusedCall(400);
};

const headerInput = (headers: IncomingHttpHeaders): Buffer => {
  const value = headers["rebroid-input"];
  const bytes = Buffer.from(
    typeof value === "string" ? value : "",
    "base64url",
  );
  if (bytes.length > MAX_STREAM_INPUT_BYTES) throw new RefusedCall(400);
  return bytes;
};

const bodyInput = async (stream: ServerHttp2Stream): Promise<Buffer> => {
  const message = new MessageBuffer(MAX_MESSAGE_BYTES);
  await readStream(stream, (chunk) => {
    if (!message.append(chunk)) throw new RefusedCall(400);
  });
  return message.take();
};

/** Serves `services`, `agent.hello` and `agent.describe` on one connection. */
export const serveOperations = (
  session: ServerHttp2Session,
  options: {
    services: MergedServices;
    hello: AgentHello;
    onHello(): void;
    work: AgentWork;
    log: AgentLog;
  },
): void => {
  const { services, work, log } = options;
  /** Ends each open feed, by its name. */
  const feeds = new Map<string, () => void>();

  const reply = (
    stream: ServerHttp2Stream,
    name: string,
    result: unknown,
  ): string => {
    const bytes = encodeMessage({ result }, MAX_MESSAGE_BYTES);
    if (bytes) {
      respondWith(stream, 200, bytes);
      return "ok";
    }
    fail(
      stream,
      name,
      new Error("The result is over the limits of one message."),
    );
    return "too-large";
  };

  const fail = (
    stream: ServerHttp2Stream,
    name: string,
    error: unknown,
  ): void =>
    respondWith(
      stream,
      422,
      encodeMessage(
        { error: services.encodeError(error, name) },
        MAX_MESSAGE_BYTES,
      ),
    );

  const feed = (
    stream: ServerHttp2Stream,
    name: string,
    operation: Operation<"feed">,
    signal: AbortSignal,
  ): void => {
    feeds.get(name)?.();
    const end = () => reset(stream);
    feeds.set(name, end);
    stream.once("close", () => {
      if (feeds.get(name) === end) feeds.delete(name);
    });
    stream.respond({ ":status": 200 });
    signal.addEventListener("abort", end, { once: true });
    operation.feed((frame) => {
      if (signal.aborted || stream.closed) return;
      const line = encodeMessage(frame, MAX_LINE_BYTES);
      if (!line || stream.writableLength > MAX_FEED_BACKLOG_BYTES) {
        log.warn("The feed was ended.", {
          feed: name,
          reason: line ? "its reader is too far behind" : "a line is too long",
        });
        reset(stream);
        return;
      }
      stream.write(Buffer.concat([line, Buffer.from("\n")]));
    }, signal);
  };

  const duplex = async (
    stream: ServerHttp2Stream,
    operation: Operation<"duplex">,
    args: unknown[],
    signal: AbortSignal,
  ): Promise<void> => {
    const served = await operation.open(args, signal);
    if (stream.destroyed || stream.closed) {
      served.destroy();
      return;
    }
    stream.respond({ ":status": 200, "rebroid-now": String(Date.now()) });
    const caller = duplexOf(stream);
    signal.addEventListener("abort", () => caller.destroy(), { once: true });
    served.pipe(caller);
    caller.pipe(served);
    served.on("error", () => caller.destroy());
    served.once("close", () => caller.end());
    caller.on("error", () => undefined);
    caller.once("close", () => served.destroy());
  };

  const run = async (
    stream: ServerHttp2Stream,
    headers: IncomingHttpHeaders,
    name: string,
    operation: ServedOperation,
  ): Promise<string> => {
    const controller = new AbortController();
    stream.once("close", () => controller.abort());
    switch (operation.kind) {
      case "read":
      case "change": {
        const args = parseInput(operation, await bodyInput(stream));
        // A change runs to its end: stopping between two calls would leave
        // half of it.
        const signal =
          operation.kind === "read"
            ? controller.signal
            : new AbortController().signal;
        return reply(stream, name, await operation.run(args, signal));
      }
      case "duplex": {
        const args = parseInput(operation, headerInput(headers));
        const signal = AbortSignal.any([controller.signal, work.stopping]);
        await duplex(stream, operation, args, signal);
        return "ok";
      }
      case "upload": {
        const args = parseInput(operation, headerInput(headers));
        const body = bodyOf(stream);
        body.on("error", () => undefined);
        return reply(
          stream,
          name,
          await operation.receive(args, body, controller.signal),
        );
      }
      case "feed":
        feed(
          stream,
          name,
          operation,
          AbortSignal.any([controller.signal, work.stopping]),
        );
        return "ok";
    }
  };

  const serve = async (
    stream: ServerHttp2Stream,
    headers: IncomingHttpHeaders,
    name: string,
    operation: ServedOperation | undefined,
  ): Promise<void> => {
    const startedAt = performance.now();
    const id = headers["rebroid-call"];
    const finish = (level: keyof AgentLog, outcome: string, error?: unknown) =>
      log[level]("Operation finished", {
        operation: operation ? name : "unknown",
        call: typeof id === "string" && CALL_ID.test(id) ? id : null,
        outcome,
        ms: Math.round(performance.now() - startedAt),
        ...(error === undefined ? {} : { err: error }),
      });
    try {
      if (work.stopping.aborted) throw new RefusedCall(503);
      if (!operation) throw new RefusedCall(404);
      const outcome = await run(stream, headers, name, operation);
      finish(operation.kind === "read" ? "debug" : "info", outcome);
    } catch (error) {
      if (error instanceof RefusedCall) {
        respondWith(stream, error.status, null);
        finish("warn", String(error.status));
      } else if (stream.closed && operation?.kind !== "change") {
        finish("info", "cancelled");
      } else {
        fail(stream, name, error);
        finish("warn", "failed", error);
      }
    }
  };

  session.on("stream", (stream, headers) => {
    // `close` says the same, and that is what everything here listens to.
    stream.on("error", () => undefined);
    const path = headers[":path"] ?? "";
    const name = path.startsWith(PATH) ? path.slice(PATH.length) : "";
    if (name === HELLO) {
      respondWith(
        stream,
        200,
        encodeMessage({ result: options.hello }, MAX_HELLO_BYTES),
      );
      options.onHello();
      return;
    }
    if (name === DESCRIBE) {
      respondWith(
        stream,
        200,
        encodeMessage({ result: services.description }, MAX_DESCRIPTION_BYTES),
      );
      return;
    }
    const operation = Object.hasOwn(services.operations, name)
      ? services.operations[name]
      : undefined;
    const served = serve(stream, headers, name, operation);
    if (operation?.kind === "change" || operation?.kind === "upload") {
      work.running.add(served);
      const forget = () => work.running.delete(served);
      served.then(forget, forget);
    }
  });
};
