import { describe, it, expect } from 'vitest';
import {
  mapIndex,
  mapPoint,
  resample,
  type RgbImage,
} from './console-resample';

/** A picture whose pixel (x, y) is (x, y, x + y). */
const gradient = (width: number, height: number): RgbImage => {
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      rgb.set([x, y, x + y], (y * width + x) * 3);
    }
  }
  return { width, height, rgb };
};

const pixelAt = (image: RgbImage, x: number, y: number) => [
  ...image.rgb.subarray(
    (y * image.width + x) * 3,
    (y * image.width + x) * 3 + 3,
  ),
];

describe('console resampling', () => {
  it('returns the same picture when the size is the same', () => {
    const image = gradient(4, 3);

    expect(resample(image, 4, 3)).toBe(image);
  });

  it('shrinks by taking the pixel under the centre of each target pixel', () => {
    const small = resample(gradient(8, 8), 4, 2);

    expect([small.width, small.height]).toEqual([4, 2]);
    expect(pixelAt(small, 0, 0)).toEqual([1, 2, 3]);
    expect(pixelAt(small, 3, 1)).toEqual([7, 6, 13]);
  });

  it('stretches by repeating pixels', () => {
    const big = resample(gradient(2, 1), 6, 2);

    expect(pixelAt(big, 0, 1)).toEqual([0, 0, 0]);
    expect(pixelAt(big, 2, 0)).toEqual([0, 0, 0]);
    expect(pixelAt(big, 3, 0)).toEqual([1, 0, 1]);
    expect(pixelAt(big, 5, 1)).toEqual([1, 0, 1]);
  });

  it('gives the same bytes every time', () => {
    const image = gradient(37, 23);

    expect(resample(image, 16, 9).rgb.equals(resample(image, 16, 9).rgb)).toBe(
      true,
    );
  });

  it('maps pointer coordinates onto the framebuffer with the same rule as the picture', () => {
    const logical = { width: 4, height: 2 };
    const framebuffer = { width: 8, height: 8 };

    expect(mapPoint({ x: 0, y: 0 }, logical, framebuffer)).toEqual({
      x: 1,
      y: 2,
    });
    expect(mapPoint({ x: 3, y: 1 }, logical, framebuffer)).toEqual({
      x: 7,
      y: 6,
    });
  });

  it('keeps the last logical pixel inside the framebuffer', () => {
    expect(mapIndex(639, 640, 1024)).toBe(1023);
    expect(mapIndex(0, 1024, 640)).toBe(0);
  });
});
