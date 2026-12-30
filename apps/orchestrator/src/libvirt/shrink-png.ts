import type { ShrinkPng } from '@rebroid/libvirt-adapter';
import sharp from 'sharp';

/**
 * Makes the picture of a screen small on a worker thread. The adapter's own way
 * keeps this thread busy, which also relays every console and terminal.
 */
export const shrinkPng: ShrinkPng = async (png, { side, maxPixels }) => {
  const { data, info } = await sharp(png, { limitInputPixels: maxPixels })
    .resize(side, side, { fit: 'inside', withoutEnlargement: true })
    // Read once more and thrown away, so its size does not matter.
    .png({ compressionLevel: 1 })
    .toBuffer({ resolveWithObject: true });
  return { png: data, width: info.width, height: info.height };
};
