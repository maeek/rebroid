import type { HostUsage } from "../contracts/metrics";

/**
 * What a host uses, as its kernel says it at one moment. CPU and network are
 * counters since the host started, so two readings give what was used between
 * them.
 */
export interface HostReading {
  uptimeSeconds: number;
  /** In the kernel's own ticks, over all CPUs. */
  cpu: { count: number; busyTicks: number; totalTicks: number };
  memory: { totalBytes: number; availableBytes: number };
  load: [number, number, number];
  /** The physical interfaces together. Null where the reader has a network of its own. */
  network: { receivedBytes: number; sentBytes: number } | null;
  /** The file systems the reader can see, each once. */
  disks: HostUsage["disks"];
  /** A sensor is named by the driver, the model of a disk and its label. */
  temperatures: HostUsage["temperatures"];
}
export type HostTemperature = HostReading["temperatures"][number];
