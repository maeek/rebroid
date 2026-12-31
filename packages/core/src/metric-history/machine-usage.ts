import type { MachineStats } from "../virtual-machines/stats";
import { rateOf } from "./history-window";
import type { Sample, SampleUnits } from "./metric-samples";

export const machineMetricTable = "machine_metric_samples";
/** The number that stands for a machine in the samples. */
export const machineSubjectTable = "machine_metric_subjects";

const mebibyte = 1_024 ** 2;

/**
 * The values of a virtual machine that are kept, in the columns of their
 * table, and what one of each stands for there. SQLite needs 8 bytes for every
 * fraction, but only as many as a whole number is long: with a number for the
 * machine as well, a sample takes about a quarter of the space.
 */
export const machineMetricUnits = {
  cpuPercent: 0.1,
  memoryBytes: mebibyte,
  memoryTotalBytes: mebibyte,
  receivedBytesPerSecond: 1,
  sentBytesPerSecond: 1,
  readBytesPerSecond: 1,
  writtenBytesPerSecond: 1,
} as const satisfies SampleUnits<string>;
export type MachineMetricColumn = keyof typeof machineMetricUnits;
export const machineMetricColumns = Object.keys(
  machineMetricUnits,
) as MachineMetricColumn[];

/** What libvirt says about a running machine. Bytes moved and CPU time are counters. */
export interface MachineReading {
  uuid: string;
  stats: MachineStats;
}

/**
 * Adds up how fast the counter of each device grew. A device that was just
 * plugged in, or that libvirt left out, does not count; null when none does.
 */
const rateOfDevices = <Device extends { target: string }>(
  previous: readonly Device[] | undefined,
  devices: readonly Device[],
  counter: (device: Device) => number | null,
  seconds: number,
  maxGapSeconds: number,
) => {
  const rates = devices.flatMap((device) => {
    const now = counter(device);
    const before = previous?.find(({ target }) => target === device.target);
    if (now === null || !before) return [];
    return (
      rateOf(counter(before) ?? undefined, now, seconds, maxGapSeconds) ?? []
    );
  });
  return rates.length ? rates.reduce((sum, rate) => sum + rate, 0) : null;
};

/** `previous` is of the same machine, or there is none. */
export const machineUsageBetween = (
  previous: MachineStats | undefined,
  stats: MachineStats,
  maxGapSeconds: number,
): Sample<MachineMetricColumn> => {
  const seconds = previous
    ? (stats.sampledAtMs - previous.sampledAtMs) / 1_000
    : Number.NaN;
  const { cpuTimeNs, vcpus, memory } = stats;
  const busyNs =
    cpuTimeNs === null
      ? null
      : rateOf(
          previous?.cpuTimeNs ?? undefined,
          cpuTimeNs,
          seconds,
          maxGapSeconds,
        );
  const disks = (counter: "readBytes" | "writeBytes") =>
    rateOfDevices(
      previous?.disks,
      stats.disks,
      (disk) => disk[counter],
      seconds,
      maxGapSeconds,
    );
  const interfaces = (counter: "receivedBytes" | "sentBytes") =>
    rateOfDevices(
      previous?.interfaces,
      stats.interfaces,
      (nic) => nic[counter],
      seconds,
      maxGapSeconds,
    );
  return {
    cpuPercent:
      busyNs === null || !vcpus
        ? null
        : Math.min(100, (busyNs / 1e9 / vcpus) * 100),
    memoryBytes: memory.usedBytes ?? memory.residentBytes,
    memoryTotalBytes:
      memory.availableBytes ?? memory.maximumBytes ?? memory.currentBytes,
    receivedBytesPerSecond: interfaces("receivedBytes"),
    sentBytesPerSecond: interfaces("sentBytes"),
    readBytesPerSecond: disks("readBytes"),
    writtenBytesPerSecond: disks("writeBytes"),
  };
};
