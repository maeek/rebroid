/** libvirt's 16 UUID bytes as the canonical lower-case string. */
export const formatUuid = (bytes: Uint8Array): string => {
  const hex = Buffer.from(bytes).toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The 16 bytes of a canonical UUID string, or null when it is not one. */
export const parseUuid = (text: string): Uint8Array | null =>
  UUID_PATTERN.test(text)
    ? new Uint8Array(Buffer.from(text.replaceAll('-', ''), 'hex'))
    : null;
