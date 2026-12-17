/** An RGB picture, three bytes per pixel, row after row. */
export interface RgbImage {
  width: number;
  height: number;
  rgb: Buffer;
}

/**
 * The source index that pixel `index` of a `to`-sized axis shows when the
 * axis is stretched over `from` pixels: the source pixel under the centre of
 * the destination pixel (nearest neighbour). Whole-number arithmetic, so the
 * same input always gives the same output.
 */
export const mapIndex = (index: number, to: number, from: number): number =>
  Math.min(from - 1, Math.floor(((2 * index + 1) * from) / (2 * to)));

/** The picture stretched or shrunk to `width` x `height`, nearest neighbour. */
export const resample = (
  image: RgbImage,
  width: number,
  height: number,
): RgbImage => {
  if (image.width === width && image.height === height) return image;
  const rgb = Buffer.alloc(width * height * 3);
  const columns = Array.from({ length: width }, (_, x) =>
    mapIndex(x, width, image.width),
  );
  for (let y = 0; y < height; y += 1) {
    const row = mapIndex(y, height, image.height) * image.width;
    let target = y * width * 3;
    for (const column of columns) {
      const source = (row + column) * 3;
      rgb[target] = image.rgb[source] ?? 0;
      rgb[target + 1] = image.rgb[source + 1] ?? 0;
      rgb[target + 2] = image.rgb[source + 2] ?? 0;
      target += 3;
    }
  }
  return { width, height, rgb };
};

/** A point of the logical resolution mapped onto the framebuffer. */
export const mapPoint = (
  point: { x: number; y: number },
  logical: { width: number; height: number },
  framebuffer: { width: number; height: number },
): { x: number; y: number } => ({
  x: mapIndex(point.x, logical.width, framebuffer.width),
  y: mapIndex(point.y, logical.height, framebuffer.height),
});
