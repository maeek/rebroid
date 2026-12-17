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
  readonly data: Buffer;

  constructor(data: Buffer) {
    this.data = data;
  }

  byte(): number {
    if (this.offset >= this.data.length) throw malformed("data ends early");
    const value = this.data[this.offset];
    this.offset += 1;
    return value;
  }

  /** Reads `count` CPIXELs into a flat red, green, blue array; the wire order is blue, green, red. */
  palette(count: number): Uint8Array {
    const bytes = count * cpixelBytes;
    if (this.offset + bytes > this.data.length) {
      throw malformed("data ends early");
    }
    const palette = new Uint8Array(bytes);
    const data = this.data;
    for (let at = 0; at < bytes; at += cpixelBytes) {
      palette[at] = data[this.offset + at + 2];
      palette[at + 1] = data[this.offset + at + 1];
      palette[at + 2] = data[this.offset + at];
    }
    this.offset += bytes;
    return palette;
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

/** The tile's place in the framebuffer bytes. */
interface TileTarget {
  data: Buffer;
  /** Byte offset of the tile's first pixel. */
  origin: number;
  /** Bytes from one framebuffer row to the next. */
  stride: number;
  width: number;
  height: number;
}

/** Paints `length` pixels of one colour from tile pixel `done` on, wrapping at tile rows. */
const paintRun = (
  target: TileTarget,
  done: number,
  length: number,
  colors: Uint8Array,
  colorAt: number,
) => {
  const { data, width } = target;
  const red = colors[colorAt];
  const green = colors[colorAt + 1];
  const blue = colors[colorAt + 2];
  let row = Math.floor(done / width);
  let column = done - row * width;
  let left = length;
  while (left > 0) {
    const count = Math.min(left, width - column);
    const start = target.origin + row * target.stride + column * 3;
    if (count <= 4) {
      let at = start;
      for (let step = 0; step < count; step += 1) {
        data[at] = red;
        data[at + 1] = green;
        data[at + 2] = blue;
        at += 3;
      }
    } else if (red === green && green === blue) {
      data.fill(red, start, start + count * 3);
    } else {
      data[start] = red;
      data[start + 1] = green;
      data[start + 2] = blue;
      const bytes = count * 3;
      for (let filled = 3; filled < bytes; filled *= 2) {
        data.copyWithin(
          start + filled,
          start,
          start + Math.min(filled, bytes - filled),
        );
      }
    }
    left -= count;
    column = 0;
    row += 1;
  }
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
  const target: TileTarget = {
    data: framebuffer.data,
    origin: (tile.y * framebuffer.width + tile.x) * 3,
    stride: framebuffer.width * 3,
    width: tile.width,
    height: tile.height,
  };
  const { data, origin, stride } = target;

  if (!rle && paletteSize === 0) {
    const source = reader.data;
    const rowBytes = tile.width * cpixelBytes;
    if (reader.offset + pixels * cpixelBytes > source.length) {
      throw malformed("data ends early");
    }
    let read = reader.offset;
    for (let row = 0; row < tile.height; row += 1) {
      let write = origin + row * stride;
      const end = read + rowBytes;
      for (; read < end; read += cpixelBytes) {
        data[write] = source[read + 2];
        data[write + 1] = source[read + 1];
        data[write + 2] = source[read];
        write += 3;
      }
    }
    reader.offset = read;
    return;
  }
  if (!rle && paletteSize === 1) {
    const [red, green, blue] = reader.palette(1);
    framebuffer.fill(tile, red, green, blue);
    return;
  }
  if (!rle && paletteSize <= 16) {
    const palette = reader.palette(paletteSize);
    const bits = bitsForPalette(paletteSize);
    const mask = (1 << bits) - 1;
    for (let row = 0; row < tile.height; row += 1) {
      let packed = 0;
      let remaining = 0;
      let write = origin + row * stride;
      for (let column = 0; column < tile.width; column += 1) {
        if (remaining === 0) {
          packed = reader.byte();
          remaining = 8;
        }
        remaining -= bits;
        const index = (packed >> remaining) & mask;
        if (index >= paletteSize) throw malformed("palette index out of range");
        const at = index * 3;
        data[write] = palette[at];
        data[write + 1] = palette[at + 1];
        data[write + 2] = palette[at + 2];
        write += 3;
      }
    }
    return;
  }
  if (rle && paletteSize === 0) {
    let done = 0;
    while (done < pixels) {
      const color = reader.palette(1);
      const length = reader.runLength();
      if (done + length > pixels) throw malformed("a run passes the tile end");
      paintRun(target, done, length, color, 0);
      done += length;
    }
    return;
  }
  if (rle && paletteSize >= 2) {
    const palette = reader.palette(paletteSize);
    let done = 0;
    while (done < pixels) {
      const entry = reader.byte();
      const index = entry & 0x7f;
      if (index >= paletteSize) throw malformed("palette index out of range");
      const length = entry & 0x80 ? reader.runLength() : 1;
      if (done + length > pixels) throw malformed("a run passes the tile end");
      paintRun(target, done, length, palette, index * 3);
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
