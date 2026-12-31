import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { screenPreviewOf } from './screen-preview';

const screen = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#123456' } })
    .png()
    .toBuffer();

describe('screenPreviewOf', () => {
  it.each([
    ['desktop', 1920, 1080, 640, 360],
    ['desktop', 3840, 2160, 640, 360],
    ['desktop', 320, 200, 320, 200],
    ['phone', 1080, 2400, 216, 480],
    ['phone', 2400, 1080, 480, 216],
  ] as const)(
    'makes a WebP of a %s screen of %i x %i',
    async (shape, width, height, ...size) => {
      const preview = await screenPreviewOf(await screen(width, height), shape);
      expect([preview.width, preview.height]).toEqual(size);
      const { format, ...image } = await sharp(
        Buffer.from(preview.webpBase64, 'base64'),
      ).metadata();
      expect(format).toBe('webp');
      expect([image.width, image.height]).toEqual(size);
    },
  );

  it('refuses what is no picture', async () => {
    await expect(
      screenPreviewOf(Buffer.from('no picture'), 'phone'),
    ).rejects.toThrow();
  });
});
