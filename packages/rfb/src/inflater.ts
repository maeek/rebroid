import { createInflate, type Inflate } from "node:zlib";
import { RfbProtocolError } from "./errors";

/**
 * One zlib stream that lives as long as the connection. ZRLE and Zlib
 * rectangles are consecutive pieces of a single stream per encoding, so the
 * state (the dictionary) must carry from one rectangle to the next.
 *
 * Output is bounded per call: a rectangle that inflates past `maxBytes` (a
 * decompression bomb) destroys the stream and rejects with an
 * RfbProtocolError. The stream is unusable afterwards, which is right
 * because the connection is dropped too.
 */
export class PersistentInflater {
  readonly #inflate: Inflate = createInflate();
  #chunks: Buffer[] = [];
  #total = 0;
  #limit = 0;
  #overflowed = false;
  #failure: Error | undefined;
  #release: (() => void) | undefined;

  constructor() {
    this.#inflate.on("data", (chunk: Buffer) => {
      this.#total += chunk.length;
      if (this.#total > this.#limit) {
        this.#overflowed = true;
        this.#chunks = [];
        this.#inflate.destroy();
        return;
      }
      this.#chunks.push(chunk);
    });
    this.#inflate.on("error", (error) => {
      this.#failure = error;
      this.#release?.();
    });
    this.#inflate.on("close", () => this.#release?.());
  }

  /** Feeds one rectangle's compressed bytes and returns everything they inflate to. */
  async inflate(compressed: Buffer, maxBytes: number): Promise<Buffer> {
    if (this.#failure || this.#inflate.destroyed) {
      throw this.#failureError();
    }
    this.#chunks = [];
    this.#total = 0;
    this.#limit = maxBytes;
    await new Promise<void>((resolve) => {
      // The write callback runs after the chunk's output was emitted. When
      // the stream fails or is destroyed meanwhile it may not run at all, so
      // the error and close events release the wait too.
      this.#release = resolve;
      this.#inflate.write(compressed, () => resolve());
    });
    this.#release = undefined;
    if (this.#overflowed || this.#failure || this.#inflate.destroyed) {
      throw this.#failureError();
    }
    const result = Buffer.concat(this.#chunks);
    this.#chunks = [];
    return result;
  }

  close(): void {
    this.#inflate.destroy();
  }

  #failureError(): Error {
    if (this.#overflowed) {
      return new RfbProtocolError(
        "over_limit",
        "A compressed rectangle inflates to more than its dimensions allow",
      );
    }
    return new RfbProtocolError(
      "malformed",
      `A compressed rectangle is not valid zlib data${this.#failure ? `: ${this.#failure.message}` : ""}`,
    );
  }
}
