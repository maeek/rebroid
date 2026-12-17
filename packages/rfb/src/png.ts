import { promisify } from "node:util";
import { crc32, deflate } from "node:zlib";

const deflateAsync = promisify(deflate);

/** A low level: screenshots are mostly flat colour, and this keeps the CPU cost small. */
const compressionLevel = 2;

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const chunk = (type: string, data: Buffer): Buffer => {
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, checksum]);
};

/**
 * Encodes 8-bit RGB pixels (three bytes each, row after row) as a PNG without
 * interlacing. The compression runs on the libuv thread pool, not the event loop.
 */
export const encodePng = async (
  width: number,
  height: number,
  rgb: Buffer,
): Promise<Buffer> => {
  if (width < 1 || height < 1) {
    throw new RangeError("A PNG needs at least one pixel");
  }
  const rowBytes = width * 3;
  if (rgb.length !== rowBytes * height) {
    throw new RangeError("The pixel data does not match the dimensions");
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.writeUInt8(8, 8); // bit depth
  header.writeUInt8(2, 9); // colour type: truecolour
  // compression 0, filter method 0, no interlace: already zero.
  const scanlines = Buffer.alloc((rowBytes + 1) * height);
  for (let row = 0; row < height; row += 1) {
    // Each scanline starts with filter type 0 (None), left as zero.
    rgb.copy(
      scanlines,
      row * (rowBytes + 1) + 1,
      row * rowBytes,
      (row + 1) * rowBytes,
    );
  }
  return Buffer.concat([
    signature,
    chunk("IHDR", header),
    chunk("IDAT", await deflateAsync(scanlines, { level: compressionLevel })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};
