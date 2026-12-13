export type ByteRange =
  | { kind: 'full' }
  | { kind: 'partial'; start: number; end: number }
  | { kind: 'unsatisfiable' };

const singleRange = /^bytes=(\d*)-(\d*)$/;

/**
 * Reads one `Range: bytes=…` request for a file of `size` bytes. Other units,
 * several ranges and malformed values are ignored, so the whole file is sent.
 */
export function parseByteRange(
  header: string | undefined,
  size: number,
): ByteRange {
  const match = header?.trim().match(singleRange);
  if (!match) return { kind: 'full' };
  const [, first, last] = match;
  if (!first && !last) return { kind: 'full' };
  if (!first) {
    const length = Number(last);
    if (!Number.isSafeInteger(length)) return { kind: 'full' };
    if (length === 0 || size === 0) return { kind: 'unsatisfiable' };
    return {
      kind: 'partial',
      start: Math.max(0, size - length),
      end: size - 1,
    };
  }
  const start = Number(first);
  const end = last ? Number(last) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end))
    return { kind: 'full' };
  if (last && end < start) return { kind: 'full' };
  if (start >= size) return { kind: 'unsatisfiable' };
  return { kind: 'partial', start, end: Math.min(end, size - 1) };
}
