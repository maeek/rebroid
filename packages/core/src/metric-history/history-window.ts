import { metricRanges, type MetricRange } from "../contracts/metric-values";

/** How often everything is measured. */
export const sampleSeconds = 30;
/** Counters further apart than this say nothing about the time in between. */
export const maxGapSeconds = 3 * sampleSeconds;
/** A measurement older than this is not what is used now. */
export const currentForMs = maxGapSeconds * 1_000;
/** More points than this are not told apart in a graph. */
const maxPoints = 300;

export const floorTo = (value: number, step: number) =>
  Math.floor(value / step) * step;

/** Which samples a graph reads, and how long a time each of its points averages. */
export const historyWindow = (range: MetricRange, now: Date) => {
  const length = metricRanges[range];
  const to = Math.floor(now.getTime() / 1_000);
  const bucketSeconds =
    Math.ceil(length / maxPoints / sampleSeconds) * sampleSeconds;
  // Whole points only, or the first would jump about with every reload.
  return { from: floorTo(to - length, bucketSeconds), to, bucketSeconds };
};
export type HistoryWindow = ReturnType<typeof historyWindow>;

/** How fast a counter grew. Null when it started again, or nothing is known. */
export const rateOf = (
  previous: number | undefined,
  current: number,
  seconds: number,
) =>
  previous === undefined ||
  current < previous ||
  !(seconds > 0 && seconds <= maxGapSeconds)
    ? null
    : (current - previous) / seconds;
