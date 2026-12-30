/**
 * How many updates a second a viewer wants, or null for as many as there are.
 * RFB has no message for it, so the compression level that a viewer asks for
 * says it as well: whoever wants more compression has a connection to spare.
 */
export const updatesPerSecondOf = (
  compressionLevel: number,
  isVideo = false,
): number | null => {
  // Between two pictures of a video little changes, so more of them cost little.
  if (isVideo) return compressionLevel >= 6 ? 15 : null;
  if (compressionLevel >= 6) return 8;
  return compressionLevel >= 4 ? 20 : null;
};

/** What follows every update: the number of the fence, then how long the last answer took. */
export const updateFenceBytes = 8;

/**
 * How many milliseconds passed from sending an earlier picture until the viewer
 * had drawn it and said so, from the payload of a fence. Null while nobody
 * knows, and for the fence of another server.
 */
export const updateDelayOf = (payload: Uint8Array): number | null => {
  if (payload.length !== updateFenceBytes) return null;
  const { buffer, byteOffset } = payload;
  return new DataView(buffer, byteOffset).getUint32(4) || null;
};
