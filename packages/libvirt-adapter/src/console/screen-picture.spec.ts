import { describe, it, expect, vi } from 'vitest';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { PREVIEW_SIDE, previewOf } from './screen-picture';

const ppm = (width: number, height: number, rgb: Buffer) =>
  Buffer.concat([Buffer.from(`P6\n${width} ${height}\n255\n`), rgb]);

const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const numbers = Buffer.alloc(8);
  numbers.writeUInt32BE(data.length, 0);
  numbers.writeUInt32BE(crc32(body), 4);
  return Buffer.concat([numbers.subarray(0, 4), body, numbers.subarray(4)]);
};

/** A PNG with the given scanlines, each starting with its filter byte. */
const png = (
  width: number,
  height: number,
  scanlines: Buffer,
  format = [8, 2, 0, 0, 0],
) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set(format, 8);
  const data = deflateSync(scanlines);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('tEXt', Buffer.from('Title\0screen')),
    // libpng splits the data into several chunks.
    chunk('IDAT', data.subarray(0, 5)),
    chunk('IDAT', data.subarray(5)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

/** The pixels of a preview, whose rows `encodePng` does not filter. */
const pixelsOf = (preview: Awaited<ReturnType<typeof previewOf>>) => {
  const bytes = Buffer.from(preview.pngBase64, 'base64');
  const start = bytes.indexOf('IDAT') + 4;
  const scanlines = inflateSync(bytes.subarray(start));
  const row = preview.width * 3;
  return Buffer.concat(
    Array.from({ length: preview.height }, (_, y) =>
      scanlines.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)),
    ),
  );
};

const refused = (bytes: Buffer) =>
  expect(previewOf(bytes)).rejects.toMatchObject({ kind: 'Unsupported' });

describe('previewOf', () => {
  it('reads a PPM', async () => {
    const rgb = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const preview = await previewOf(ppm(2, 2, rgb));
    expect(preview).toMatchObject({ width: 2, height: 2 });
    expect(pixelsOf(preview)).toEqual(rgb);
  });

  it('undoes every row filter of a PNG', async () => {
    const [width, height] = [4, 5];
    const row = width * 3;
    const rgb = Buffer.from(
      Array.from({ length: row * height }, (_, i) => (i * 37 + i * i) % 256),
    );
    const at = (x: number, y: number) =>
      x < 0 || y < 0 ? 0 : rgb[y * row + x];
    const nearest = (a: number, b: number, c: number) =>
      [a, b, c].reduce((best, next) =>
        Math.abs(a + b - c - next) < Math.abs(a + b - c - best) ? next : best,
      );
    const guesses = [
      () => 0,
      (x: number, y: number) => at(x - 3, y),
      (x: number, y: number) => at(x, y - 1),
      (x: number, y: number) => Math.floor((at(x - 3, y) + at(x, y - 1)) / 2),
      (x: number, y: number) =>
        nearest(at(x - 3, y), at(x, y - 1), at(x - 3, y - 1)),
    ];
    const scanlines = Buffer.concat(
      guesses.map((guess, y) =>
        Buffer.from([
          y,
          ...Array.from(
            { length: row },
            (_, x) => (at(x, y) - guess(x, y)) & 255,
          ),
        ]),
      ),
    );
    expect(pixelsOf(await previewOf(png(width, height, scanlines)))).toEqual(
      rgb,
    );
  });

  it.each([1, 2, 3, 4])(
    'takes the row above the first as zero with filter %i',
    async (filter) => {
      const first = [filter, 10, 20, 30, 40, 50, 60];
      const left = [1, 4].includes(filter);
      const half = filter === 3;
      const next = (value: number, before: number) =>
        value + (left ? before : 0) + (half ? before >> 1 : 0);
      expect(pixelsOf(await previewOf(png(2, 1, Buffer.from(first))))).toEqual(
        Buffer.from([10, 20, 30, next(40, 10), next(50, 20), next(60, 30)]),
      );
    },
  );

  it('lets other work run while it reads a large screen', async () => {
    const [width, height] = [1920, 1080];
    let turns = 0;
    const count = setInterval(() => (turns += 1), 0);
    try {
      await previewOf(ppm(width, height, Buffer.alloc(width * height * 3)));
    } finally {
      clearInterval(count);
    }
    expect(turns).toBeGreaterThan(2);
  });

  it('leaves a PNG to what the process has for it, but not a PPM', async () => {
    const small = { png: Buffer.from('small'), width: 4, height: 3 };
    const shrinkPng = vi.fn().mockResolvedValue(small);
    const picture = png(1, 1, Buffer.alloc(4));
    expect(await previewOf(picture, shrinkPng)).toEqual({
      pngBase64: small.png.toString('base64'),
      width: 4,
      height: 3,
    });
    expect(shrinkPng).toHaveBeenCalledWith(picture, {
      side: PREVIEW_SIDE,
      maxPixels: 8192 * 4096,
    });

    await previewOf(ppm(1, 1, Buffer.alloc(3)), shrinkPng);
    expect(shrinkPng).toHaveBeenCalledTimes(1);

    shrinkPng.mockRejectedValue(new Error('damaged'));
    await expect(previewOf(picture, shrinkPng)).rejects.toMatchObject({
      kind: 'Unsupported',
    });
  });

  it('averages a large screen down to a preview', async () => {
    const [width, height] = [1920, 1080];
    const rgb = Buffer.alloc(width * height * 3);
    for (let i = 0; i < rgb.length; i += 3)
      rgb.fill((i / 3) % 3 ? 0 : 90, i, i + 3);
    const preview = await previewOf(ppm(width, height, rgb));
    expect(preview).toMatchObject({ width: PREVIEW_SIDE, height: 360 });
    expect(pixelsOf(preview).every((value) => value === 30)).toBe(true);
  });

  it.each([
    [1366, 768, 640, 360],
    [800, 600, 640, 480],
    [1080, 1920, 360, 640],
    [5120, 1, 640, 1],
    [640, 400, 640, 400],
  ])('makes %i x %i a preview of %i x %i', async (width, height, ...size) => {
    const preview = await previewOf(
      ppm(width, height, Buffer.alloc(width * height * 3, 70)),
    );
    expect([preview.width, preview.height]).toEqual(size);
    expect(pixelsOf(preview).every((value) => value === 70)).toBe(true);
  });

  it('refuses what is no picture, is cut short or is too large', async () => {
    await refused(Buffer.alloc(0));
    await refused(Buffer.from('GIF89a'));
    await refused(ppm(2, 2, Buffer.alloc(11)));
    await refused(ppm(100_000, 100_000, Buffer.alloc(0)));
    await refused(png(2, 2, Buffer.alloc(13)));
    await refused(png(2, 2, Buffer.alloc(15)));
    await refused(png(2, 1, Buffer.from([9, 0, 0, 0, 0, 0, 0])));
    await refused(png(2, 2, Buffer.alloc(14), [8, 6, 0, 0, 0]));
    await refused(png(2, 2, Buffer.alloc(14)).subarray(0, 60));
  });
});
