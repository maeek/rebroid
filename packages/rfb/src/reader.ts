import type { Readable } from "node:stream";
import { RfbStreamClosedError } from "./errors";

/**
 * Reads exactly `length` bytes from a stream in paused mode. Bytes beyond
 * the request stay in the stream's buffer, so after a handshake the caller
 * can pipe or listen for 'data' without losing anything.
 *
 * Rejects with RfbStreamClosedError when the stream ends first, with the
 * stream's own error when it failed, and with the signal's reason on abort.
 */
export const readExact = (
  stream: Readable,
  length: number,
  signal?: AbortSignal,
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    if (length === 0) {
      resolve(Buffer.alloc(0));
      return;
    }
    const cleanup = () => {
      stream.off("readable", attempt);
      stream.off("end", attempt);
      stream.off("close", attempt);
      stream.off("error", fail);
      signal?.removeEventListener("abort", onAbort);
    };
    const fail = (error: unknown) => {
      cleanup();
      reject(error);
    };
    const onAbort = () => fail(signal?.reason);
    function attempt() {
      if (stream.errored) {
        fail(new RfbStreamClosedError({ cause: stream.errored }));
        return;
      }
      const chunk: Buffer | null = stream.read(length);
      if (chunk?.length === length) {
        cleanup();
        resolve(chunk);
        return;
      }
      if (chunk || stream.readableEnded || stream.destroyed) {
        fail(new RfbStreamClosedError());
      }
    }
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    stream.on("readable", attempt);
    stream.on("end", attempt);
    stream.on("close", attempt);
    stream.on("error", fail);
    signal?.addEventListener("abort", onAbort, { once: true });
    attempt();
  });
