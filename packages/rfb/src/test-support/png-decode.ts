import { inflateSync } from "node:zlib";

const signature = "89504e470d0a1a0a";

// Table-driven CRC-32, written out so PNG tests do not use the encoder's own checksum.
const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (bytes: Buffer) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = table[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

export interface DecodedPng {
  width: number;
  height: number;
  /** 8-bit RGB, row after row. */
  rgb: Buffer;
  /** Chunk types in file order. */
  chunks: string[];
}

/** A minimal decoder for 8-bit truecolour, non-interlaced PNGs (filters 0 and 1). It verifies every chunk CRC. */
export const decodePng = (png: Buffer): DecodedPng => {
  if (png.subarray(0, 8).toString("hex") !== signature) {
    throw new Error("Not a PNG");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  const chunks: string[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + length);
    const stored = png.readUInt32BE(offset + 8 + length);
    if (crc(png.subarray(offset + 4, offset + 8 + length)) !== stored) {
      throw new Error(`Bad CRC in ${type}`);
    }
    chunks.push(type);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 2 || body[12] !== 0) {
        throw new Error("Unsupported PNG format");
      }
    }
    if (type === "IDAT") idat.push(body);
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const rowBytes = width * 3;
  const rgb = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (rowBytes + 1)];
    if (filter > 1) throw new Error(`Unsupported filter ${filter}`);
    for (let i = 0; i < rowBytes; i += 1) {
      const left = filter === 1 && i >= 3 ? rgb[y * rowBytes + i - 3] : 0;
      rgb[y * rowBytes + i] = (raw[y * (rowBytes + 1) + 1 + i] + left) & 255;
    }
  }
  return { width, height, rgb, chunks };
};
