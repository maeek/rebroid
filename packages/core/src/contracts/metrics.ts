import { z } from "zod";
import { metricRangeNames } from "./metric-values";
import { isoDateTimeField } from "./fields";
import { named } from "./schema";

/**
 * What hosts and containers used, now and before. A history is one array of
 * times and one array per value, with null where nothing was measured.
 */

export const metricRangeQuerySchema = z.strictObject({
  range: z.enum(metricRangeNames).default("1h"),
});
export type MetricRangeQuery = z.output<typeof metricRangeQuerySchema>;

const maybe = z.number().nullable();
// An agent sends these too, so everything it repeats has an end.
const values = z.array(maybe).max(1_000);

const historyShape = {
  from: isoDateTimeField,
  to: isoDateTimeField,
  bucketSeconds: z.number().int().meta({
    description:
      "How much time one point stands for. A wider gap between points means that nothing was measured.",
  }),
  retentionDays: z.number().int().nullable().meta({
    description: "How long the host keeps its history. Null while it is away.",
  }),
  at: z.array(z.number().int()).max(1_000).meta({
    description: "The start of each point, in seconds since 1970.",
  }),
};

// Hosts

const hostDiskSchema = named("HostDiskUsageDto", {
  device: z.string().max(255),
  usedBytes: z.number(),
  totalBytes: z.number(),
});

const hostTemperatureSchema = named("HostTemperatureDto", {
  kind: z.enum(["cpu", "memory", "disk", "gpu", "other"]),
  sensor: z.string().max(255),
  celsius: z.number(),
});

const hostUsageShape = {
  cpuPercent: maybe.meta({
    description: "Of all CPUs together, 0 to 100, since the reading before.",
  }),
  memoryUsedBytes: maybe,
  memoryTotalBytes: maybe,
  load1: maybe,
  load5: maybe,
  load15: maybe,
  diskUsedBytes: maybe,
  diskTotalBytes: maybe,
  receivedBytesPerSecond: maybe,
  sentBytesPerSecond: maybe,
  cpuCelsius: maybe,
  memoryCelsius: maybe,
  diskCelsius: maybe,
  gpuCelsius: maybe,
};

export const hostUsageSchema = named("HostUsageDto", {
  ...hostUsageShape,
  measuredAt: isoDateTimeField,
  cpuCount: z.number().int(),
  uptimeSeconds: z.number(),
  disks: z.array(hostDiskSchema).max(64),
  temperatures: z.array(hostTemperatureSchema).max(256),
});
export type HostUsage = z.output<typeof hostUsageSchema>;

export const hostMetricsSchema = named("HostMetricsDto", {
  ...historyShape,
  state: z.enum(["measured", "waiting", "away", "unsupported"]).meta({
    description:
      "`away` while its agent, which keeps the history, is not connected. `unsupported` when the host is reached without an agent, or through one older than this.",
  }),
  now: hostUsageSchema.nullable(),
  history: named(
    "HostUsageHistoryDto",
    Object.fromEntries(
      Object.keys(hostUsageShape).map((name) => [name, values]),
    ) as Record<keyof typeof hostUsageShape, typeof values>,
  ),
});
export type HostMetrics = z.output<typeof hostMetricsSchema>;

// Containers

const containerUsageShape = {
  cpuPercent: maybe.meta({ description: "Of all CPUs together, 0 to 100." }),
  memoryBytes: maybe,
  memoryLimitBytes: maybe,
  receivedBytesPerSecond: maybe,
  sentBytesPerSecond: maybe,
  readBytesPerSecond: maybe,
  writtenBytesPerSecond: maybe,
};

export const containerMetricsSchema = named("ContainerMetricsDto", {
  ...historyShape,
  history: named(
    "ContainerUsageHistoryDto",
    Object.fromEntries(
      Object.keys(containerUsageShape).map((name) => [name, values]),
    ) as Record<keyof typeof containerUsageShape, typeof values>,
  ),
});
export type ContainerMetrics = z.output<typeof containerMetricsSchema>;

/** What a running container used at the last measurement. */
export const containerUsageNowSchema = z.object({
  id: z.string().max(255),
  cpuPercent: z.number(),
  memoryBytes: z.number(),
});
export type ContainerUsageNow = z.output<typeof containerUsageNowSchema>;
