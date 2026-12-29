import { inflate } from 'node:zlib';
import { promisify } from 'node:util';
import { encodePng } from '@rebroid/rfb';
import { LibvirtAdapterError } from '../contracts/libvirt-error';

const inflateAsync = promisify(inflate);

/** The longest side of a preview. */
export const PREVIEW_SIDE = 640;
/** The most pixels a screen may have: a 8192 x 4096 one. */
const MAX_PIXELS = 8192 * 4096;
/** The most bytes a picture may take: a screen of `MAX_PIXELS` without compression, and its header. */
export const MAX_PICTURE_BYTES = MAX_PIXELS * 3 + 1024;

/** 8-bit RGB, three bytes per pixel, row after row. */
interface Picture {
  width: number;
  height: number;
  rgb: Buffer;
}

const unreadable = () =>
  new LibvirtAdapterError(
    'Unsupported',
    'The picture of the screen has a format Rebroid cannot read.',
  );

const assertSize = (width: number, height: number) => {
  if (width < 1 || height < 1 || width * height > MAX_PIXELS)
    throw unreadable();
};

/** `P6 <width> <height> 255`, one white space, then the pixels. QEMU before 7.1 sends it. */
const readPpm = (bytes: Buffer): Picture => {
  const header = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(
    bytes.toString('latin1', 0, 64),
  );
  if (!header) throw unreadable();
  const width = Number(header[1]);
  const height = Number(header[2]);
  assertSize(width, height);
  const rgb = bytes.subarray(header[0].length);
  if (rgb.length < width * height * 3) throw unreadable();
  return { width, height, rgb };
};

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

const paeth = (left: number, up: number, upLeft: number) => {
  const byLeft = Math.abs(up - upLeft);
  const byUp = Math.abs(left - upLeft);
  const byUpLeft = Math.abs(left + up - 2 * upLeft);
  if (byLeft <= byUp && byLeft <= byUpLeft) return left;
  return byUp <= byUpLeft ? up : upLeft;
};

/** Undoes PNG's row filters. `scanlines` holds one filter byte before each row. */
const unfilter = (scanlines: Buffer, width: number, height: number): Buffer => {
  const row = width * 3;
  // The row above the first and the pixel left of a row count as zero.
  const rgb = Buffer.alloc(row * height);
  for (let y = 0; y < height; y += 1) {
    const from = y * (row + 1);
    const to = y * row;
    const filter = scanlines[from];
    if (filter > 4) throw unreadable();
    if (filter === 0) {
      scanlines.copy(rgb, to, from + 1, from + 1 + row);
      continue;
    }
    for (let x = 0; x < row; x += 1) {
      const left = x < 3 ? 0 : rgb[to + x - 3];
      const up = y === 0 ? 0 : rgb[to + x - row];
      let guess = left;
      if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4)
        guess = paeth(left, up, x < 3 || y === 0 ? 0 : rgb[to + x - row - 3]);
      rgb[to + x] = scanlines[from + 1 + x] + guess;
    }
  }
  return rgb;
};

/** The PNG QEMU writes: 8-bit RGB without interlacing. */
const readPng = async (bytes: Buffer): Promise<Picture> => {
  let size: { width: number; height: number } | undefined;
  const data: Buffer[] = [];
  let offset = PNG_SIGNATURE.length;
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR' && body.length === 13) {
      size = { width: body.readUInt32BE(0), height: body.readUInt32BE(4) };
      const [depth, color, , , interlace] = body.subarray(8);
      if (depth !== 8 || color !== 2 || interlace !== 0) throw unreadable();
    } else if (type === 'IDAT') data.push(body);
    offset += length + 12;
  }
  if (!size) throw unreadable();
  const { width, height } = size;
  assertSize(width, height);
  const expected = (width * 3 + 1) * height;
  const scanlines = await inflateAsync(Buffer.concat(data), {
    maxOutputLength: expected,
  }).catch(() => {
    throw unreadable();
  });
  if (scanlines.length !== expected) throw unreadable();
  return { width, height, rgb: unfilter(scanlines, width, height) };
};

/**
 * Makes the longest side of a larger screen `PREVIEW_SIDE`. Each pixel is the
 * average of all it covers, so that text stays readable.
 */
const shrink = ({ width, height, rgb }: Picture): Picture => {
  const side = Math.max(width, height);
  if (side <= PREVIEW_SIDE)
    return { width, height, rgb: rgb.subarray(0, width * height * 3) };
  const small = {
    width: Math.max(1, Math.round((width * PREVIEW_SIDE) / side)),
    height: Math.max(1, Math.round((height * PREVIEW_SIDE) / side)),
  };
  const out = Buffer.alloc(small.width * small.height * 3);
  let write = 0;
  for (let y = 0; y < small.height; y += 1) {
    const top = Math.floor((y * height) / small.height);
    const bottom = Math.ceil(((y + 1) * height) / small.height);
    for (let x = 0; x < small.width; x += 1) {
      const left = Math.floor((x * width) / small.width);
      const right = Math.ceil(((x + 1) * width) / small.width);
      const count = (bottom - top) * (right - left);
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let row = top; row < bottom; row += 1) {
        let read = (row * width + left) * 3;
        for (let column = left; column < right; column += 1) {
          red += rgb[read];
          green += rgb[read + 1];
          blue += rgb[read + 2];
          read += 3;
        }
      }
      out[write] = red / count;
      out[write + 1] = green / count;
      out[write + 2] = blue / count;
      write += 3;
    }
  }
  return { ...small, rgb: out };
};

/** A small PNG of the picture libvirt took of a screen, which is a PPM or a PNG. */
export const previewOf = async (bytes: Buffer) => {
  const isPng = bytes.subarray(0, 8).equals(PNG_SIGNATURE);
  const { width, height, rgb } = shrink(
    isPng ? await readPng(bytes) : readPpm(bytes),
  );
  const png = await encodePng(width, height, rgb);
  return { pngBase64: png.toString('base64'), width, height };
};
