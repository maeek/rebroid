import type { MachineSnapshot as MachineSnapshotAnswer } from '@rebroid/core/virtual-machines/machines';
import type { MachineSnapshot } from '@rebroid/libvirt-adapter/contracts';

export const machineSnapshotDto = (
  snapshot: MachineSnapshot,
): MachineSnapshotAnswer => ({
  name: snapshot.name,
  description: snapshot.description,
  createdAtMs: snapshot.createdAtMs,
  state: snapshot.state,
  parent: snapshot.parent,
  current: snapshot.current,
  memory: snapshot.memory,
  disks: snapshot.disks.map((disk) => ({
    target: disk.target,
    location: disk.location,
  })),
});
