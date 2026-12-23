import type { Duplex } from "node:stream";

const MAX_EARLY_BYTES = 64 * 1024;

/** A caller waiting for its upgrade: notices when it leaves and keeps what it already sent. */
export class WaitingCaller {
  private readonly left = new AbortController();
  private readonly early: Buffer[];
  private earlyBytes: number;

  constructor(
    readonly socket: Duplex,
    head: Buffer,
  ) {
    this.early = [head];
    this.earlyBytes = head.byteLength;
    socket.on("error", this.leave);
    socket.on("data", this.keep);
    socket.once("end", this.leave);
    socket.once("close", this.leave);
  }

  /** Aborted once the caller is gone. */
  get signal() {
    return this.left.signal;
  }

  /** Hands the socket over, paused, with the bytes it has sent so far. */
  release(): Buffer {
    this.socket.off("data", this.keep);
    this.socket.off("end", this.leave);
    this.socket.off("close", this.leave);
    this.socket.pause();
    return Buffer.concat(this.early);
  }

  private readonly leave = () => this.left.abort();

  private readonly keep = (chunk: Buffer) => {
    this.earlyBytes += chunk.byteLength;
    if (this.earlyBytes > MAX_EARLY_BYTES) this.socket.destroy();
    else this.early.push(chunk);
  };
}
