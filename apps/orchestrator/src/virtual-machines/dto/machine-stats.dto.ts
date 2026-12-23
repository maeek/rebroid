import type { MachineStats as MachineStatsAnswer } from '@rebroid/core/virtual-machines/stats';
import type { MachineStats } from '@rebroid/libvirt-adapter/contracts';

export const machineStatsDto = (stats: MachineStats): MachineStatsAnswer => ({
  sampledAtMs: stats.sampledAtMs,
  cpuTimeNs: stats.cpuTimeNs,
  vcpus: stats.vcpus,
  memory: { ...stats.memory },
  disks: stats.disks.map((disk) => ({ ...disk })),
  interfaces: stats.interfaces.map((item) => ({ ...item })),
});
