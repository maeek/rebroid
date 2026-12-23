import type { Http2Stream } from "node:http2";
import { z } from "zod";
import { wasCutOff } from "./byte-streams";
import { MAX_JSON_VALUES } from "./limits";
import { AgentLinkError } from "./types";

const COMMA = 0x2c;
const ARRAY = 0x5b;
const OBJECT = 0x7b;

const fitsValueLimit = (bytes: Buffer): boolean => {
  let values = 0;
  for (const byte of bytes) {
    if (byte === COMMA || byte === ARRAY || byte === OBJECT) values += 1;
  }
  return values <= MAX_JSON_VALUES;
};

/**
 * Reads a JSON message of the other end. It is counted first, because a few
 * bytes per value can keep the parser, and what validates its result, busy
 * for seconds.
 */
export const parseMessage = (bytes: Buffer): unknown => {
  if (!fitsValueLimit(bytes)) throw new AgentLinkError("unusable");
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new AgentLinkError("unusable");
  }
};

/**
 * An array of `item` that stops at the first one that does not fit. `z.array`
 * goes on and collects an issue for every missing field of every item, which
 * for a hostile message is hundreds of megabytes.
 */
export const listOf = <Item extends z.ZodType>(item: Item) =>
  z.array(z.unknown()).transform((values, context): z.output<Item>[] => {
    const items: z.output<Item>[] = [];
    for (const [index, value] of values.entries()) {
      const parsed = item.safeParse(value);
      if (!parsed.success) {
        context.addIssue({
          code: "custom",
          message: "An item does not fit.",
          path: [index],
        });
        return z.NEVER;
      }
      items.push(parsed.data);
    }
    return items;
  });

/** A message of this end as bytes. Null when the other end would refuse it. */
export const encodeMessage = (
  message: unknown,
  maxBytes: number,
): Buffer | null => {
  const bytes = Buffer.from(JSON.stringify(message));
  return bytes.length <= maxBytes && fitsValueLimit(bytes) ? bytes : null;
};

/**
 * Collects a message. It copies: a received chunk is a slice of a much larger
 * buffer, which a peer sending single bytes could otherwise keep alive.
 */
export class MessageBuffer {
  #bytes = Buffer.alloc(0);
  #length = 0;

  constructor(readonly maxBytes: number) {}

  /** False when the message is too long. */
  append(chunk: Buffer): boolean {
    const length = this.#length + chunk.length;
    if (length > this.maxBytes) return false;
    if (length > this.#bytes.length) {
      const grown = Buffer.allocUnsafeSlow(
        Math.min(Math.max(length, this.#bytes.length * 2), this.maxBytes),
      );
      this.#bytes.copy(grown, 0, 0, this.#length);
      this.#bytes = grown;
    }
    chunk.copy(this.#bytes, this.#length);
    this.#length = length;
    return true;
  }

  /** The message so far. The buffer starts over. */
  take(): Buffer {
    const message = this.#bytes.subarray(0, this.#length);
    this.#bytes = Buffer.alloc(0);
    this.#length = 0;
    return message;
  }
}

/**
 * Reads what a stream carries until its end. `accept` sees every chunk; an
 * error it throws ends the reading. Rejects with `lost` when the stream was
 * cut off.
 */
export const readStream = (
  stream: Http2Stream,
  accept: (chunk: Buffer) => void,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const settle = (failure?: unknown) => {
      stream.off("data", onData);
      if (failure === undefined) resolve();
      else reject(failure as Error);
    };
    const onData = (chunk: Buffer) => {
      try {
        accept(chunk);
      } catch (error) {
        settle(error);
      }
    };
    const onEnd = () =>
      settle(wasCutOff(stream) ? new AgentLinkError("lost") : undefined);
    if (stream.destroyed) {
      settle(new AgentLinkError("lost"));
      return;
    }
    stream.on("data", onData);
    stream.prependOnceListener("end", onEnd);
    stream.once("close", () => settle(new AgentLinkError("lost")));
  });
