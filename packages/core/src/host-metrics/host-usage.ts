import type { HostUsage } from "../contracts/metrics";
import { rateOf } from "../metric-history/history-window";
import type { HostReading } from "./host-reading";
import { temperatureOfPart } from "./read-host";

export const hostMetricTable = "host_metric_samples";

/** The values of a host that are kept, in the columns of their table. */
export const hostMetricColumns = [
  "cpuPercent",
  "memoryUsedBytes",
  "memoryTotalBytes",
  "load1",
  "load5",
  "load15",
  "diskUsedBytes",
  "diskTotalBytes",
  "receivedBytesPerSecond",
  "sentBytesPerSecond",
  "cpuCelsius",
  "memoryCelsius",
  "diskCelsius",
  "gpuCelsius",
] as const satisfies (keyof HostUsage)[];
export type HostMetricColumn = (typeof hostMetricColumns)[number];

const cpuPercentBetween = (
  previous: HostReading | undefined,
  { cpu }: HostReading,
  seconds: number,
  maxGapSeconds: number,
) => {
  if (!previous || !(seconds > 0 && seconds <= maxGapSeconds)) return null;
  const total = cpu.totalTicks - previous.cpu.totalTicks;
  const busy = cpu.busyTicks - previous.cpu.busyTicks;
  return total > 0 ? Math.min(100, Math.max(0, (busy / total) * 100)) : null;
};

const sumOf = <T>(rows: readonly T[], value: (row: T) => number) =>
  rows.length ? rows.reduce((sum, row) => sum + value(row), 0) : null;

/** What a host used between two readings of its kernel's counters, and has in use now. */
export const hostUsageBetween = (
  previous: HostReading | undefined,
  reading: HostReading,
  measuredAt: Date,
  maxGapSeconds: number,
): HostUsage => {
  // By the host's own clock. It starts again with the counters.
  const seconds = previous
    ? reading.uptimeSeconds - previous.uptimeSeconds
    : Number.NaN;
  const { memory, load, network, disks, temperatures } = reading;
  return {
    measuredAt: measuredAt.toISOString(),
    cpuCount: reading.cpu.count,
    uptimeSeconds: reading.uptimeSeconds,
    cpuPercent: cpuPercentBetween(previous, reading, seconds, maxGapSeconds),
    memoryUsedBytes: memory.totalBytes - memory.availableBytes,
    memoryTotalBytes: memory.totalBytes,
    load1: load[0],
    load5: load[1],
    load15: load[2],
    diskUsedBytes: sumOf(disks, ({ usedBytes }) => usedBytes),
    diskTotalBytes: sumOf(disks, ({ totalBytes }) => totalBytes),
    receivedBytesPerSecond: network
      ? rateOf(
          previous?.network?.receivedBytes,
          network.receivedBytes,
          seconds,
          maxGapSeconds,
        )
      : null,
    sentBytesPerSecond: network
      ? rateOf(
          previous?.network?.sentBytes,
          network.sentBytes,
          seconds,
          maxGapSeconds,
        )
      : null,
    cpuCelsius: temperatureOfPart(temperatures, "cpu"),
    memoryCelsius: temperatureOfPart(temperatures, "memory"),
    diskCelsius: temperatureOfPart(temperatures, "disk"),
    gpuCelsius: temperatureOfPart(temperatures, "gpu"),
    disks,
    temperatures,
  };
};
