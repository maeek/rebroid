/**
 * How many updates a second a viewer wants, or null for as many as there are.
 * RFB has no message for it, so the compression level that a viewer asks for
 * says it as well: whoever wants more compression has a connection to spare.
 */
export const updatesPerSecondOf = (compressionLevel: number): number | null => {
  if (compressionLevel >= 6) return 8;
  return compressionLevel >= 4 ? 20 : null;
};
