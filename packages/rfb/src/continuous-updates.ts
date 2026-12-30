import { Duplex } from "node:stream";
import { ClientMessageParser, type ClientMessage } from "./client-parser";
import { encoding } from "./constants";
import {
  encodeEndOfContinuousUpdates,
  encodeFramebufferUpdateRequest,
  encodeServerFence,
  type UpdateRequestArea,
} from "./messages";
import { ServerMessageParser, type ServerMessageType } from "./server-parser";
import { UpdatePace } from "./update-pace";
import { updatesPerSecondOf } from "./update-rate";

export interface ContinuousUpdatesOptions {
  /**
   * The server is known to have no continuous updates, as QEMU, so they are
   * offered at once. Otherwise they are after the first update, because a
   * server that has them says so before.
   */
  serverLacksThem?: boolean;
}

const fenceBytes = 4;
/** One read of a local socket. */
const bufferBytes = 64 * 1024;

const compressionLevelOf = (encodings: readonly number[]) => {
  const level = encodings.find(
    (value) =>
      value >= encoding.compressionLevel0 &&
      value <= encoding.compressionLevel0 + 9,
  );
  return level === undefined ? 0 : level - encoding.compressionLevel0;
};

/**
 * The viewer's end of a connection whose server gets continuous updates (RFB's
 * extension of that name) from here when it has none.
 *
 * Without them a server sends one update for each request, so a viewer gets one
 * for each round trip. QEMU also looks for changes less and less often while no
 * request waits. Here the next request is made beside the server, as soon as
 * the viewer's connection has room.
 *
 * A fence follows every update. The viewer answers it once it has handled what
 * came before, which tells `UpdatePace` how fast the whole way to it is.
 */
class ContinuousUpdates extends Duplex {
  readonly #server: Duplex;
  readonly #lacksThem: boolean;
  /** Null once the server's messages are not followed any more. */
  #messages: ServerMessageParser | null = new ServerMessageParser();
  readonly #requests = new ClientMessageParser();
  readonly #pace = new UpdatePace();
  #isInitialised = false;
  #isWanted = false;
  #isOffered = false;
  /** What the viewer wants kept up to date. Null while it asks for every update itself. */
  #area: UpdateRequestArea | null = null;
  #isAsked = false;
  #fence = 0;
  #updateBytes = 0;
  /** Messages for the viewer that wait for the end of the server's. */
  #added: Buffer[] = [];
  #timer: NodeJS.Timeout | undefined;
  /** The reader paused this stream. */
  #isHeld = false;

  constructor(server: Duplex, options: ContinuousUpdatesOptions) {
    super({ allowHalfOpen: false, highWaterMark: bufferBytes });
    this.#server = server;
    this.#lacksThem = options.serverLacksThem ?? false;
    server.on("data", (chunk: Buffer) => this.#receive(chunk));
    server.on("error", (error) => this.destroy(error));
    server.once("end", () => this.push(null));
    server.once("close", () => this.destroy());
  }

  /** Holds the server at once. Pictures that pile up here would be old when they leave. */
  override pause() {
    this.#isHeld = true;
    this.#server.pause();
    return super.pause();
  }

  override resume() {
    this.#isHeld = false;
    this.#server.resume();
    return super.resume();
  }

  override _read() {
    // Node also reads ahead while the reader is paused.
    if (!this.#isHeld) this.#server.resume();
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    done: (error?: Error | null) => void,
  ) {
    let passed: Buffer;
    try {
      passed = this.#passed(chunk);
    } catch (error) {
      done(error as Error);
      return;
    }
    if (passed.length === 0) done();
    else this.#server.write(passed, done);
  }

  override _final(done: () => void) {
    this.#server.end();
    done();
  }

  override _destroy(error: Error | null, done: (error?: Error | null) => void) {
    clearTimeout(this.#timer);
    this.#area = null;
    this.#server.destroy();
    done(error);
  }

  // ---- from the viewer ----

  /** The viewer's bytes without the messages that are answered here. */
  #passed(chunk: Buffer): Buffer {
    // ClientInit is one byte.
    const init = this.#isInitialised ? 0 : 1;
    this.#isInitialised = true;
    const messages = this.#requests
      .push(chunk.subarray(init))
      .filter((message) => this.#passes(message));
    return Buffer.concat([
      chunk.subarray(0, init),
      ...messages.map(({ raw }) => raw),
    ]);
  }

  #passes(message: ClientMessage): boolean {
    switch (message.type) {
      case "setPixelFormat":
        this.#messages?.setPixelFormat(message.pixelFormat);
        return true;
      case "setEncodings": {
        const { encodings } = message;
        this.#isWanted =
          encodings.includes(encoding.continuousUpdates) &&
          encodings.includes(encoding.fence);
        this.#pace.updatesPerSecond = updatesPerSecondOf(
          compressionLevelOf(encodings),
        );
        if (this.#lacksThem) this.#offer();
        return true;
      }
      case "enableContinuousUpdates": {
        if (!this.#isOffered) return true;
        const { x, y, width, height } = message;
        this.#area = message.enable ? { x, y, width, height } : null;
        if (message.enable) this.#ask();
        else this.#add(encodeEndOfContinuousUpdates());
        return false;
      }
      case "clientFence":
        if (!this.#isOffered || message.payload.length !== fenceBytes)
          return true;
        this.#pace.arrived(message.payload.readUInt32BE(0), performance.now());
        this.#ask();
        return false;
      default:
        return true;
    }
  }

  // ---- from the server ----

  #receive(chunk: Buffer) {
    if (!this.#messages) {
      this.#pass(chunk);
      return;
    }
    let ends: ReturnType<ServerMessageParser["push"]>;
    try {
      ends = this.#messages.push(chunk);
    } catch (error) {
      // No viewer reads on from here either. One that asks for itself may say so.
      if (this.#isOffered) this.destroy(error as Error);
      else this.#giveUp(chunk);
      return;
    }
    let from = 0;
    for (const { type, end } of ends) {
      this.#updateBytes += end - from;
      if (this.#answersForItself(type)) {
        this.#giveUp(chunk.subarray(from));
        return;
      }
      // A second offer would turn them off in the viewer.
      if (type !== "endOfContinuousUpdates")
        this.#pass(chunk.subarray(from, end));
      from = end;
      if (type === "framebufferUpdate") this.#updated();
      this.#updateBytes = 0;
      this.#flush();
    }
    this.#updateBytes += chunk.length - from;
    if (from < chunk.length) this.#pass(chunk.subarray(from));
  }

  #answersForItself(type: ServerMessageType) {
    return (
      !this.#isOffered &&
      (type === "endOfContinuousUpdates" || type === "serverFence")
    );
  }

  /** From here on, both directions pass as they are. */
  #giveUp(rest: Buffer) {
    this.#messages = null;
    this.#pass(rest);
  }

  #pass(bytes: Buffer) {
    if (!this.push(bytes)) this.#server.pause();
  }

  #updated() {
    this.#isAsked = false;
    if (!this.#isOffered) this.#offer();
    else if (this.#area) this.#addFence(this.#updateBytes);
    this.#ask();
  }

  // ---- in between ----

  #offer() {
    if (!this.#messages || !this.#isWanted || this.#isOffered) return;
    this.#isOffered = true;
    this.#add(encodeEndOfContinuousUpdates());
    // It measures the way while that is still empty.
    this.#addFence(0);
  }

  #addFence(bytes: number) {
    this.#fence = (this.#fence + 1) >>> 0;
    const payload = Buffer.alloc(fenceBytes);
    payload.writeUInt32BE(this.#fence);
    this.#pace.sent(this.#fence, bytes, performance.now());
    this.#add(encodeServerFence(payload));
  }

  #add(message: Buffer) {
    this.#added.push(message);
    if (!this.#messages?.isInMessage) this.#flush();
  }

  #flush() {
    for (const message of this.#added.splice(0)) this.#pass(message);
  }

  /** Asks the server for the next update, now or once the viewer's connection has room. */
  #ask() {
    clearTimeout(this.#timer);
    if (!this.#area || this.#isAsked) return;
    const waitMs = this.#pace.waitMs(performance.now());
    if (waitMs === null) return;
    if (waitMs > 0) {
      this.#timer = setTimeout(() => this.#ask(), waitMs);
      return;
    }
    this.#isAsked = true;
    this.#server.write(encodeFramebufferUpdateRequest(true, this.#area));
  }
}

/**
 * Puts continuous updates between a viewer and a VNC server that is past the
 * security handshake, with ClientInit still to come. It takes over the stream.
 *
 * Nothing changes for a viewer that does not list them, for a server that has
 * them itself, and for one that sends what the library cannot follow. So it can
 * stand on the way more than once: the one next to the server counts.
 */
export const withContinuousUpdates = (
  server: Duplex,
  options: ContinuousUpdatesOptions = {},
): Duplex => {
  const viewer = new ContinuousUpdates(server, options);
  // As with a socket, a failure is also seen by who reads or writes.
  viewer.on("error", () => undefined);
  return viewer;
};
