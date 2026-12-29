/** Values of the metrics contracts that the browser uses, kept apart from zod. */

/** How far back a graph goes, with its length in seconds. */
export const metricRanges = {
  "1h": 3_600,
  "6h": 21_600,
  "24h": 86_400,
  "7d": 604_800,
} as const;
export type MetricRange = keyof typeof metricRanges;
export const metricRangeNames = Object.keys(metricRanges) as [
  MetricRange,
  ...MetricRange[],
];

/** How many days samples are kept, unless the host is told otherwise. */
export const metricRetentionDays = { default: 7, max: 90 } as const;

/** How many seconds may lie between two measurements. */
export const metricSampleSeconds = [15, 30, 60] as const;
export const defaultMetricSampleSeconds = 30;
