import sharp from 'sharp';

const DATA_URL_PATTERN = /^data:([^;,]+);base64,([\s\S]+)$/;

export const imagePixelLimit = 4096 * 4096;

export const parseImageDataUrl = (dataUrl: string) => {
  const match = dataUrl.match(DATA_URL_PATTERN);
  if (!match) return null;
  return {
    mimeType: match[1],
    buffer: Buffer.from(match[2], 'base64'),
  };
};

/** The size of an image as it is shown. Null when it cannot be read. */
export const readImageSize = async (dataUrl: string) => {
  const parsed = parseImageDataUrl(dataUrl);
  if (!parsed) return null;
  try {
    const { width, height } = await sharp(parsed.buffer, {
      limitInputPixels: imagePixelLimit,
    })
      .rotate()
      .metadata();
    return width && height ? { width, height } : null;
  } catch {
    return null;
  }
};
