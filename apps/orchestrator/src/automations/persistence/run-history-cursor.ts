/**
 * A run history cursor pins later pages to the snapshot the first page saw: rows inserted after it (new runs) are
 * excluded, so they cannot shift the offset and repeat rows, whatever the sort.
 */
export type RunHistoryCursor = {
  /** The highest run rowid that existed when the first page was read. */
  before: number;
  /** Rows of that snapshot already returned. */
  offset: number;
};

const maxOffset = 1_000_000;

export const encodeRunHistoryCursor = ({ before, offset }: RunHistoryCursor) =>
  Buffer.from(JSON.stringify({ b: before, o: offset })).toString('base64url');

/** Returns undefined for anything a client could send that this encoder did not produce. */
export const decodeRunHistoryCursor = (
  value: string,
): RunHistoryCursor | undefined => {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const { b: before, o: offset } = parsed as Record<string, unknown>;
  if (!Number.isSafeInteger(before) || !Number.isSafeInteger(offset))
    return undefined;
  if ((before as number) < 0 || (offset as number) < 0) return undefined;
  if ((offset as number) > maxOffset) return undefined;
  return { before: before as number, offset: offset as number };
};
