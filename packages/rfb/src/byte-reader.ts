import type { Readable } from "node:stream";
import { readExact } from "./reader";

/** Sequential typed reads from a stream in paused mode, built on `readExact`. */
export class ByteReader {
  readonly #stream: Readable;
  readonly #signal: AbortSignal | undefined;

  constructor(stream: Readable, signal?: AbortSignal) {
    this.#stream = stream;
    this.#signal = signal;
  }

  bytes(length: number): Promise<Buffer> {
    return readExact(this.#stream, length, this.#signal);
  }

  async u8(): Promise<number> {
    return (await this.bytes(1)).readUInt8(0);
  }

  async u16(): Promise<number> {
    return (await this.bytes(2)).readUInt16BE(0);
  }

  async u32(): Promise<number> {
    return (await this.bytes(4)).readUInt32BE(0);
  }

  async i32(): Promise<number> {
    return (await this.bytes(4)).readInt32BE(0);
  }
}
