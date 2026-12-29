import type { ScreenPreview } from '@rebroid/core/contracts/shared-answers';
import sharp from 'sharp';
import { imagePixelLimit } from './image-data-url';

/** The longest side of a preview, in pixels. Tiles show a phone narrower than a desktop. */
const previewSides = { phone: 480, desktop: 640 } as const;

/** Makes the small WebP that lists show of a screen. A screen that is already smaller keeps its size. */
export const encodeScreenPreview = (
  image: Buffer,
  shape: keyof typeof previewSides,
) => {
  const side = previewSides[shape];
  return sharp(image, { limitInputPixels: imagePixelLimit })
    .resize(side, side, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 65 })
    .toBuffer({ resolveWithObject: true });
};

/** The preview as the API answers with it. */
export const screenPreviewOf = async (
  image: Buffer,
  shape: keyof typeof previewSides,
): Promise<ScreenPreview> => {
  const { data, info } = await encodeScreenPreview(image, shape);
  return {
    webpBase64: data.toString('base64'),
    width: info.width,
    height: info.height,
  };
};
