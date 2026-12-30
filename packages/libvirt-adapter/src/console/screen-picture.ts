import { inflate } from 'node:zlib';
import { setImmediate as nextTurn } from 'node:timers/promises';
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

/** How many bytes of a picture are read before other work gets a turn: consoles run on the same thread. */
const BYTES_PER_TURN = 1024 * 1024;

/** 8-bit RGB, three bytes per pixel. The first row starts at `start`, and each next one `stride` bytes later. */
interface Picture {
  width: number;
  height: number;
  rgb: Buffer;
  start: number;
  stride: number;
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
  const start = header[0].length;
  if (bytes.length - start < width * height * 3) throw unreadable();
  return { width, height, rgb: bytes, start, stride: width * 3 };
};

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

/**
 * Undoes the filter of the row at `from`, in place. The row above, which has its
 * final values, starts at `above`. A loop of its own for each filter keeps this
 * fast: a large screen has millions of bytes.
 */
const unfilterRow = (
  bytes: Buffer,
  filter: number,
  from: number,
  above: number,
  length: number,
) => {
  if (filter === 1) {
    for (let x = 3; x < length; x += 1) bytes[from + x] += bytes[from + x - 3];
  } else if (filter === 2) {
    for (let x = 0; x < length; x += 1) bytes[from + x] += bytes[above + x];
  } else if (filter === 3) {
    for (let x = 0; x < 3; x += 1) bytes[from + x] += bytes[above + x] >> 1;
    for (let x = 3; x < length; x += 1)
      bytes[from + x] += (bytes[from + x - 3] + bytes[above + x]) >> 1;
  } else if (filter === 4) {
    // Paeth: the neighbour closest to left + up - upLeft.
    for (let channel = 0; channel < 3; channel += 1) {
      let left = 0;
      let upLeft = 0;
      for (let x = channel; x < length; x += 3) {
        const up = bytes[above + x];
        const byLeft = Math.abs(up - upLeft);
        const byUp = Math.abs(left - upLeft);
        const byUpLeft = Math.abs(left + up - 2 * upLeft);
        let guess = upLeft;
        if (byLeft <= byUp && byLeft <= byUpLeft) guess = left;
        else if (byUp <= byUpLeft) guess = up;
        left = (bytes[from + x] + guess) & 255;
        bytes[from + x] = left;
        upLeft = up;
      }
    }
  } else if (filter !== 0) throw unreadable();
};

/** Undoes PNG's row filters in place. `scanlines` holds one filter byte before each row. */
const unfilter = async (scanlines: Buffer, width: number, height: number) => {
  const row = width * 3;
  const stride = row + 1;
  const rowsPerTurn = Math.ceil(BYTES_PER_TURN / stride);
  for (let y = 0; y < height; y += 1) {
    if (y > 0 && y % rowsPerTurn === 0) await nextTurn();
    const from = y * stride + 1;
    let filter = scanlines[from - 1];
    let above = from - stride;
    if (y === 0) {
      // The row above the first counts as zero: `up` changes nothing, and Paeth guesses `left`.
      if (filter === 2) filter = 0;
      else if (filter === 4) filter = 1;
      else if (filter === 3) {
        for (let x = 3; x < row; x += 1)
          scanlines[from + x] += scanlines[from + x - 3] >> 1;
        continue;
      }
      above = from;
    }
    unfilterRow(scanlines, filter, from, above, row);
  }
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
  await unfilter(scanlines, width, height);
  return { width, height, rgb: scanlines, start: 1, stride: width * 3 + 1 };
};

/** A side of the preview, for a picture whose longest side is `longest`. */
const scaled = (side: number, longest: number) =>
  Math.max(1, Math.round((side * Math.min(PREVIEW_SIDE, longest)) / longest));

/**
 * Makes the longest side of a larger screen `PREVIEW_SIDE`. Each pixel is the
 * average of all it covers, so that text stays readable.
 */
const shrink = async ({ width, height, rgb, start, stride }: Picture) => {
  const side = Math.max(width, height);
  const small = {
    width: scaled(width, side),
    height: scaled(height, side),
  };
  const rowsPerTurn = Math.ceil(
    BYTES_PER_TURN / ((stride * height) / small.height),
  );
  const out = Buffer.alloc(small.width * small.height * 3);
  let write = 0;
  for (let y = 0; y < small.height; y += 1) {
    if (y > 0 && y % rowsPerTurn === 0) await nextTurn();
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
        let read = start + row * stride + left * 3;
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

/**
 * Makes a PNG small without keeping this thread busy: its longest side at most
 * `side`. Refuses one that is damaged or has more than `maxPixels`.
 */
export type ShrinkPng = (
  png: Buffer,
  limits: { side: number; maxPixels: number },
) => Promise<{ png: Buffer; width: number; height: number }>;

/**
 * A small PNG of the picture libvirt took of a screen, which is a PPM or a PNG.
 * `shrinkPng` reads the PNG, where the process has something better than this file.
 */
export const previewOf = async (bytes: Buffer, shrinkPng?: ShrinkPng) => {
  const isPng = bytes.subarray(0, 8).equals(PNG_SIGNATURE);
  if (isPng && shrinkPng) {
    const small = await shrinkPng(bytes, {
      side: PREVIEW_SIDE,
      maxPixels: MAX_PIXELS,
    }).catch(() => {
      throw unreadable();
    });
    return {
      pngBase64: small.png.toString('base64'),
      width: small.width,
      height: small.height,
    };
  }
  const { width, height, rgb } = await shrink(
    isPng ? await readPng(bytes) : readPpm(bytes),
  );
  const png = await encodePng(width, height, rgb);
  return { pngBase64: png.toString('base64'), width, height };
};
