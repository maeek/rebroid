import type Dockerode from 'dockerode';

export type ContainerCpuSample = Pick<Dockerode.ContainerStats, 'cpu_stats'>;

/**
 * Uses Docker's primed previous sample when present. One-shot stats leave
 * `precpu_stats` empty, so the caller passes its own earlier sample instead.
 */
export const calculateContainerCpuUsagePercent = (
  stats: Dockerode.ContainerStats,
  previous?: ContainerCpuSample,
) => {
  const baseline = stats.precpu_stats?.system_cpu_usage
    ? stats.precpu_stats
    : previous?.cpu_stats;
  if (!baseline?.system_cpu_usage) return 0;
  const cpuDelta =
    (stats.cpu_stats?.cpu_usage?.total_usage ?? 0) -
    (baseline.cpu_usage?.total_usage ?? 0);
  const systemDelta =
    (stats.cpu_stats?.system_cpu_usage ?? 0) - baseline.system_cpu_usage;

  if (cpuDelta <= 0 || systemDelta <= 0) {
    return 0;
  }

  return (cpuDelta / systemDelta) * 100;
};

export const calculateContainerMemoryUsageBytes = (
  stats: Dockerode.ContainerStats,
) => {
  const inactiveFile =
    stats.memory_stats?.stats?.total_inactive_file ??
    stats.memory_stats?.stats?.inactive_file ??
    0;
  return Math.max((stats.memory_stats?.usage ?? 0) - inactiveFile, 0);
};

export const calculateContainerNetworkUsageBytes = (
  stats: Dockerode.ContainerStats,
) =>
  Object.values(stats.networks ?? {}).reduce(
    (usage, network) => ({
      rxBytes: usage.rxBytes + (network.rx_bytes ?? 0),
      txBytes: usage.txBytes + (network.tx_bytes ?? 0),
    }),
    { rxBytes: 0, txBytes: 0 },
  );

export const calculateContainerBlockUsageBytes = (
  stats: Dockerode.ContainerStats,
) => {
  const usage = { readBytes: 0, writtenBytes: 0 };
  // Null on an engine that does not count it.
  const entries = (stats.blkio_stats?.io_service_bytes_recursive ??
    []) as readonly { op?: string; value?: number }[];
  for (const { op, value = 0 } of entries) {
    // cgroup v1 writes them with a capital.
    if (op?.toLowerCase() === 'read') usage.readBytes += value;
    else if (op?.toLowerCase() === 'write') usage.writtenBytes += value;
  }
  return usage;
};
