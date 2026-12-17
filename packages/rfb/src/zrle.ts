import { RfbProtocolError } from "./errors";
import type { Framebuffer, Rectangle } from "./framebuffer";

const tileSize = 64;
/** A CPIXEL is three bytes for the 32-bit true-colour format this client requests. */
const cpixelBytes = 3;

const malformed = (message: string) =>
  new RfbProtocolError("malformed", `ZRLE: ${message}`);

/**
 * The most bytes the inflated data of a ZRLE rectangle can hold: a tile of
 * plain RLE with one-pixel runs costs four bytes per pixel, plus the
 * subencoding byte, and a palette tile carries up to 127 palette entries.
 */
export const maxZrleInflatedBytes = (width: number, height: number): number => {
  const tiles = Math.ceil(width / tileSize) * Math.ceil(height / tileSize);
  return width * height * 4 + tiles * (1 + 127 * cpixelBytes);
};

class TileReader {
  offset = 0;
  readonly #data: Buffer;

  constructor(data: Buffer) {
    this.#data = data;
  }

  byte(): number {
    if (this.offset >= this.#data.length) throw malformed("data ends early");
    const value = this.#data[this.offset];
    this.offset += 1;
    return value;
  }

  /** A CPIXEL as [red, green, blue]; the wire order is blue, green, red. */
  cpixel(): [number, number, number] {
    if (this.offset + cpixelBytes > this.#data.length) {
      throw malformed("data ends early");
    }
    const blue = this.#data[this.offset];
    const green = this.#data[this.offset + 1];
    const red = this.#data[this.offset + 2];
    this.offset += cpixelBytes;
    return [red, green, blue];
  }

  /** One more than the sum of the length bytes, up to the first byte that is not 255. */
  runLength(): number {
    let length = 1;
    let next = 255;
    while (next === 255) {
      next = this.byte();
      length += next;
    }
    return length;
  }
}

const bitsForPalette = (size: number) => {
  if (size === 2) return 1;
  if (size <= 4) return 2;
  return 4;
};

const decodeTile = (
  reader: TileReader,
  framebuffer: Framebuffer,
  tile: Rectangle,
) => {
  const subencoding = reader.byte();
  const rle = (subencoding & 0x80) !== 0;
  const paletteSize = subencoding & 0x7f;
  const pixels = tile.width * tile.height;
  const put = (index: number, color: readonly [number, number, number]) => {
    framebuffer.setPixel(
      tile.x + (index % tile.width),
      tile.y + Math.floor(index / tile.width),
      color[0],
      color[1],
      color[2],
    );
  };

  if (!rle && paletteSize === 0) {
    for (let index = 0; index < pixels; index += 1) put(index, reader.cpixel());
    return;
  }
  if (!rle && paletteSize === 1) {
    const [red, green, blue] = reader.cpixel();
    framebuffer.fill(tile, red, green, blue);
    return;
  }
  if (!rle && paletteSize <= 16) {
    const palette = Array.from({ length: paletteSize }, () => reader.cpixel());
    const bits = bitsForPalette(paletteSize);
    const mask = (1 << bits) - 1;
    for (let row = 0; row < tile.height; row += 1) {
      let packed = 0;
      let remaining = 0;
      for (let column = 0; column < tile.width; column += 1) {
        if (remaining === 0) {
          packed = reader.byte();
          remaining = 8;
        }
        remaining -= bits;
        const index = (packed >> remaining) & mask;
        const color = palette[index];
        if (!color) throw malformed("palette index out of range");
        put(row * tile.width + column, color);
      }
    }
    return;
  }
  if (rle && paletteSize === 0) {
    let done = 0;
    while (done < pixels) {
      const color = reader.cpixel();
      const length = reader.runLength();
      if (done + length > pixels) throw malformed("a run passes the tile end");
      for (let step = 0; step < length; step += 1) put(done + step, color);
      done += length;
    }
    return;
  }
  if (rle && paletteSize >= 2) {
    const palette = Array.from({ length: paletteSize }, () => reader.cpixel());
    let done = 0;
    while (done < pixels) {
      const entry = reader.byte();
      const color = palette[entry & 0x7f];
      if (!color) throw malformed("palette index out of range");
      const length = entry & 0x80 ? reader.runLength() : 1;
      if (done + length > pixels) throw malformed("a run passes the tile end");
      for (let step = 0; step < length; step += 1) put(done + step, color);
      done += length;
    }
    return;
  }
  throw malformed(`unused subencoding ${subencoding}`);
};

/** Decodes the inflated data of one ZRLE rectangle into the framebuffer. */
export const decodeZrle = (
  framebuffer: Framebuffer,
  rect: Rectangle,
  inflated: Buffer,
): void => {
  framebuffer.assertInside(rect);
  const reader = new TileReader(inflated);
  for (let y = 0; y < rect.height; y += tileSize) {
    for (let x = 0; x < rect.width; x += tileSize) {
      decodeTile(reader, framebuffer, {
        x: rect.x + x,
        y: rect.y + y,
        width: Math.min(tileSize, rect.width - x),
        height: Math.min(tileSize, rect.height - y),
      });
    }
  }
  if (reader.offset !== inflated.length) {
    throw malformed("data remains after the last tile");
  }
};
