import { rateOf } from "./history-window";
import type { Sample } from "./metric-samples";

export const containerMetricTable = "container_metric_samples";
/** The values of a container that are kept, in the columns of their table. */
export const containerMetricColumns = [
  "cpuPercent",
  "memoryBytes",
  "memoryLimitBytes",
  "receivedBytesPerSecond",
  "sentBytesPerSecond",
  "readBytesPerSecond",
  "writtenBytesPerSecond",
] as const;
export type ContainerMetricColumn = (typeof containerMetricColumns)[number];

/** What an engine says about a running container. Bytes moved are counters since it started. */
export interface ContainerReading {
  id: string;
  cpuUsagePercent: number;
  memoryUsageBytes: number;
  memoryLimitBytes: number | null;
  networkRxBytes: number;
  networkTxBytes: number;
  blockReadBytes: number;
  blockWrittenBytes: number;
  collectedAt: string;
}

type Counter =
  "networkRxBytes" | "networkTxBytes" | "blockReadBytes" | "blockWrittenBytes";

/** `previous` is of the same container, or there is none. */
export const containerUsageBetween = (
  previous: ContainerReading | undefined,
  reading: ContainerReading,
  maxGapSeconds: number,
): Sample<ContainerMetricColumn> => {
  const seconds = previous
    ? (Date.parse(reading.collectedAt) - Date.parse(previous.collectedAt)) /
      1_000
    : Number.NaN;
  const rate = (counter: Counter) =>
    rateOf(previous?.[counter], reading[counter], seconds, maxGapSeconds);
  return {
    cpuPercent: reading.cpuUsagePercent,
    memoryBytes: reading.memoryUsageBytes,
    memoryLimitBytes: reading.memoryLimitBytes,
    receivedBytesPerSecond: rate("networkRxBytes"),
    sentBytesPerSecond: rate("networkTxBytes"),
    readBytesPerSecond: rate("blockReadBytes"),
    writtenBytesPerSecond: rate("blockWrittenBytes"),
  };
};
