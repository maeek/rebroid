const signature = Buffer.from('89504e470d0a1a0a', 'hex');

/** The size in the header of a PNG. Null for anything else, because a workspace can send what it likes. */
export const pngSizeOf = (png: Buffer) => {
  if (png.length < 24 || !png.subarray(0, 8).equals(signature)) return null;
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const isUsable = (side: number) => side > 0 && side <= 65_536;
  return isUsable(width) && isUsable(height) ? { width, height } : null;
};
