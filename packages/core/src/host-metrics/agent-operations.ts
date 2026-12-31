import { z } from "zod";
import { metricRangeNames } from "../contracts/metric-values";
import {
  containerMetricsSchema,
  containerUsageNowSchema,
  hostMetricsSchema,
  machineMetricsSchema,
  updateMetricSettingsSchema,
} from "../contracts/metrics";

/** The service of a host agent that tells what its host, and the containers and virtual machines on it, use and used. */
export const HOST_SERVICE = "host";

const hostId = z.string();
const range = z.enum(metricRangeNames);
const read = <
  const Args extends readonly z.ZodType[],
  Result extends z.ZodType,
>(
  args: Args,
  result: Result,
  deadlineMs = 10_000,
) => ({ kind: "read" as const, args, result, deadlineMs });

/** The operations of the service. Each takes the id of the host first. */
export const hostServiceOperations = {
  "host.metrics": read([hostId, range], hostMetricsSchema),
  /** Of a container by its name, which outlives the container. */
  "host.containerMetrics": read(
    [hostId, z.string().min(1).max(255), range],
    containerMetricsSchema,
  ),
  /** Of a virtual machine by its UUID. */
  "host.machineMetrics": read([hostId, z.guid(), range], machineMetricsSchema),
  /** What the running containers use now. It comes from memory, and a list waits for it. */
  "host.containerUsage": read(
    [hostId],
    z.array(containerUsageNowSchema).max(1_000),
    2_000,
  ),
  /** How it measures from now on, also after it starts again. */
  "host.configureMetrics": {
    kind: "change",
    args: [hostId, updateMetricSettingsSchema],
    result: z.null(),
    deadlineMs: 5_000,
  },
} as const;
export type HostServiceOperation = keyof typeof hostServiceOperations;
