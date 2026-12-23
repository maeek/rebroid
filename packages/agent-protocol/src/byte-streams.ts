import type { Http2Stream } from "node:http2";
import { Duplex, Readable } from "node:stream";
import { AgentLinkError } from "./types";

/**
 * Ends a stream so that the other end knows it was cut off. `close(code)`
 * would first end this side's body in good order, and a part of an upload
 * would look like all of it.
 */
export const reset = (stream: Http2Stream): void => {
  stream.destroy(new Error("The stream was reset."));
};

/** Below this, a chunk costs less to copy than the 16 KiB it may keep alive. */
const COPIED_CHUNK_BYTES = 4 * 1024;

/**
 * Tells `onBytes` what arrives on a stream and copies its small chunks. Each
 * is a slice of the whole record it came in, so a paused stream would let a
 * peer that sends single bytes hold 16 KiB for every byte its window allows.
 * Pausing does not stop what is within the window, hence `push` and not a
 * `data` listener.
 */
export const watchChunks = (
  stream: Http2Stream,
  onBytes: (length: number) => void,
): void => {
  const push = stream.push.bind(stream);
  stream.push = (chunk: Buffer | null, encoding) => {
    if (chunk) onBytes(chunk.length);
    return push(
      chunk && chunk.length < COPIED_CHUNK_BYTES ? Buffer.from(chunk) : chunk,
      encoding,
    );
  };
};

/**
 * Whether an `end` event only means that the stream or its session is gone.
 * Node emits it for those as well, and nothing but this tells them apart. Ask
 * in a prepended listener: a short message can arrive as a whole before anyone
 * listens, and Node's own listener then destroys the finished stream.
 */
export const wasCutOff = (stream: Http2Stream): boolean =>
  stream.destroyed || stream.aborted || Boolean(stream.rstCode);

/**
 * Feeds what an HTTP/2 stream carries into `target`, with its backpressure.
 * `target` fails with `lost` when the stream was cut off.
 */
const receive = (stream: Http2Stream, target: Readable): void => {
  let ended = false;
  const lose = () => target.destroy(new AgentLinkError("lost"));
  stream.on("data", (chunk: Buffer) => {
    if (!target.push(chunk)) stream.pause();
  });
  stream.prependOnceListener("end", () => {
    if (wasCutOff(stream)) {
      lose();
      return;
    }
    ended = true;
    target.push(null);
  });
  stream.once("close", () => {
    if (!ended || stream.rstCode) lose();
  });
};

/** The body of a request. Destroying it leaves the stream open for a reply. */
export const bodyOf = (stream: Http2Stream): Readable => {
  const body = new Readable({ read: () => void stream.resume() });
  receive(stream, body);
  return body;
};

/** Both directions of a stream. Destroying it resets the stream. */
export const duplexOf = (stream: Http2Stream): Duplex => {
  const lostOr = (done: (error?: Error | null) => void) => (error?: unknown) =>
    done(error ? new AgentLinkError("lost") : null);
  const duplex = new Duplex({
    read: () => void stream.resume(),
    write: (chunk: Buffer, encoding, done) =>
      void stream.write(chunk, encoding, lostOr(done)),
    final: (done) => {
      if (stream.closed) done();
      else stream.end(() => done());
    },
    destroy: (error, done) => {
      reset(stream);
      done(error);
    },
  });
  receive(stream, duplex);
  return duplex;
};
