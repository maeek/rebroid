import { RfbProtocolError } from "./errors";

/** The most pixels a framebuffer may hold (a 8192 x 4096 screen), so a hostile size cannot exhaust memory. */
export const defaultMaxFramebufferPixels = 8192 * 4096;

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The client's picture of the remote screen: 8-bit RGB, three bytes per
 * pixel, row after row. Decoders write into it; `screenshot()` encodes it.
 */
export class Framebuffer {
  #width = 0;
  #height = 0;
  #data = Buffer.alloc(0);
  readonly #maxPixels: number;

  constructor(maxPixels = defaultMaxFramebufferPixels) {
    this.#maxPixels = maxPixels;
  }

  get width(): number {
    return this.#width;
  }

  get height(): number {
    return this.#height;
  }

  /** The RGB bytes. The buffer is replaced by `resize`, so do not keep it. */
  get data(): Buffer {
    return this.#data;
  }

  /** Takes a new size and clears the picture to black, as the server then repaints everything. */
  resize(width: number, height: number): void {
    if (width * height > this.#maxPixels) {
      throw new RfbProtocolError(
        "over_limit",
        `A ${width}x${height} framebuffer exceeds the limit of ${this.#maxPixels} pixels`,
      );
    }
    this.#width = width;
    this.#height = height;
    this.#data = Buffer.alloc(width * height * 3);
  }

  /** Throws unless the rectangle lies inside the framebuffer. */
  assertInside(rect: Rectangle): void {
    if (
      rect.x + rect.width > this.#width ||
      rect.y + rect.height > this.#height
    ) {
      throw new RfbProtocolError(
        "malformed",
        `Rectangle ${rect.width}x${rect.height} at ${rect.x},${rect.y} lies outside the ${this.#width}x${this.#height} framebuffer`,
      );
    }
  }

  setPixel(x: number, y: number, red: number, green: number, blue: number) {
    const offset = (y * this.#width + x) * 3;
    this.#data[offset] = red;
    this.#data[offset + 1] = green;
    this.#data[offset + 2] = blue;
  }

  fill(rect: Rectangle, red: number, green: number, blue: number) {
    if (rect.width <= 0 || rect.height <= 0) return;
    const data = this.#data;
    const rowBytes = rect.width * 3;
    const first = (rect.y * this.#width + rect.x) * 3;
    // Paint the first row, then copy it down the rest.
    if (red === green && green === blue) {
      data.fill(red, first, first + rowBytes);
    } else {
      data[first] = red;
      data[first + 1] = green;
      data[first + 2] = blue;
      for (let filled = 3; filled < rowBytes; filled *= 2) {
        const length = Math.min(filled, rowBytes - filled);
        data.copyWithin(first + filled, first, first + length);
      }
    }
    const stride = this.#width * 3;
    for (let row = 1; row < rect.height; row += 1) {
      const start = first + row * stride;
      data.copyWithin(start, first, first + rowBytes);
    }
  }

  /** Writes 4-byte pixels in the client's format (blue, green, red, unused). */
  writeBgrx(rect: Rectangle, source: Buffer) {
    let read = 0;
    for (let y = rect.y; y < rect.y + rect.height; y += 1) {
      let write = (y * this.#width + rect.x) * 3;
      for (let x = 0; x < rect.width; x += 1) {
        this.#data[write] = source[read + 2];
        this.#data[write + 1] = source[read + 1];
        this.#data[write + 2] = source[read];
        write += 3;
        read += 4;
      }
    }
  }

  /** CopyRect: the source is read as it was before the copy, so overlapping areas are safe. */
  copy(source: Rectangle, destinationX: number, destinationY: number) {
    const rows: Buffer[] = [];
    for (let y = 0; y < source.height; y += 1) {
      const start = ((source.y + y) * this.#width + source.x) * 3;
      rows.push(
        Buffer.from(this.#data.subarray(start, start + source.width * 3)),
      );
    }
    rows.forEach((row, y) => {
      row.copy(
        this.#data,
        ((destinationY + y) * this.#width + destinationX) * 3,
      );
    });
  }
}
