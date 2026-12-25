/** One DER element, for specs. Independent of the code it checks. */
export const der = (tag: number, ...content: Uint8Array[]): Buffer => {
  const body = Buffer.concat(content);
  const length =
    body.length < 0x80
      ? [body.length]
      : body.length < 0x100
        ? [0x81, body.length]
        : [0x82, body.length >> 8, body.length & 0xff];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
};

/** The elements in `bytes`, one after the other. */
export const readDer = (
  bytes: Buffer,
): { tag: number; content: Buffer; all: Buffer }[] => {
  const elements = [];
  for (let offset = 0; offset < bytes.length;) {
    const first = bytes[offset + 1];
    const size = first < 0x80 ? 0 : first - 0x80;
    const start = offset + 2 + size;
    const end =
      start + (size === 0 ? first : bytes.readUIntBE(offset + 2, size));
    if (end > bytes.length) throw new Error('The DER element is truncated.');
    elements.push({
      tag: bytes[offset],
      content: bytes.subarray(start, end),
      all: bytes.subarray(offset, end),
    });
    offset = end;
  }
  return elements;
};
