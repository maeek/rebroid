import { Duplex } from "node:stream";

class Endpoint extends Duplex {
  peer: Endpoint | undefined;
  #pendingWrite: (() => void) | undefined;

  constructor() {
    super({ allowHalfOpen: false });
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ) {
    const peer = this.peer;
    if (!peer || peer.destroyed) {
      callback();
    } else if (peer.push(chunk)) {
      callback();
    } else {
      peer.#pendingWrite = callback;
    }
  }

  override _read() {
    const release = this.#pendingWrite;
    this.#pendingWrite = undefined;
    release?.();
  }

  override _final(callback: (error?: Error | null) => void) {
    this.peer?.push(null);
    callback();
  }

  override _destroy(
    error: Error | null,
    callback: (error?: Error | null) => void,
  ) {
    const peer = this.peer;
    if (peer && !peer.destroyed) {
      if (error) {
        peer.destroy(error);
      } else {
        peer.push(null);
      }
    }
    callback(error);
  }
}

/**
 * Two connected in-memory streams, like a socket pair: what one writes the
 * other reads, ending or destroying one ends the other, and backpressure
 * works. Both sides are real Duplex streams.
 */
export const createDuplexPair = (): [Duplex, Duplex] => {
  const first = new Endpoint();
  const second = new Endpoint();
  first.peer = second;
  second.peer = first;
  return [first, second];
};
