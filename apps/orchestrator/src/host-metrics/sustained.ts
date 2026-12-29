import { maxGapSecondsOf } from '@rebroid/core/metric-history/history-window';

/**
 * Whether every value of the last `minutes` was at least `limit`. Time that
 * nobody measured is not sustained use, so a gap says no.
 */
export const isSustained = (
  at: readonly number[],
  values: readonly (number | null)[],
  { limit, minutes }: { limit: number; minutes: number },
  sampleSeconds: number,
  now: Date,
): boolean => {
  const maxGapSeconds = maxGapSecondsOf(sampleSeconds);
  const end = now.getTime() / 1_000;
  const from = end - minutes * 60;
  let later = end;
  for (let index = at.length - 1; index >= 0; index -= 1) {
    const value = values[index];
    if (value === null || value < limit || later - at[index] > maxGapSeconds)
      return false;
    if (at[index] <= from) return true;
    later = at[index];
  }
  return false;
};
