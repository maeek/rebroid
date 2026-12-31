import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { shrinkPng } from './shrink-png';

const limits = { side: 640, maxPixels: 4_000_000 };

const screen = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#123456' } })
    .png()
    .toBuffer();

describe('shrinkPng', () => {
  it.each([
    [1920, 1080, 640, 360],
    [1080, 1920, 360, 640],
    [320, 200, 320, 200],
  ])('makes %i x %i a PNG of %i x %i', async (width, height, ...size) => {
    const small = await shrinkPng(await screen(width, height), limits);
    expect([small.width, small.height]).toEqual(size);
    const { format, ...image } = await sharp(small.png).metadata();
    expect([format, image.width, image.height]).toEqual(['png', ...size]);
  });

  it('refuses what is no picture or is too large', async () => {
    await expect(shrinkPng(Buffer.from('no'), limits)).rejects.toThrow();
    await expect(
      shrinkPng(await screen(1920, 1080), { ...limits, maxPixels: 1_000_000 }),
    ).rejects.toThrow();
  });
});
