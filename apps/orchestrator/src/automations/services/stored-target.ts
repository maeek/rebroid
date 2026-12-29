import {
  containerEngineHostId,
  containerWorkspaceHostId,
} from '@rebroid/core/automation/target-capabilities';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import { deviceHostId } from '../persistence/automation-runs.repository';

/** What a machine that is not a device is called at the start of a message. */
export const machineNouns: Record<
  Exclude<WorkflowTargetRef['kind'], 'device'>,
  string
> = {
  'virtual-machine': 'A virtual machine',
  'container-workspace': 'A container workspace',
  container: 'A container',
};

/** How a table keeps the machine that something starts a workflow on. */
export interface StoredTarget {
  /** Null for a device: whether it is managed or external is read when it is used. */
  targetKind: 'virtual-machine' | 'container-workspace' | 'container' | null;
  /** The libvirt host of a virtual machine, `containerWorkspaceHostId` or `containerEngineHostId`. Empty for a device. */
  targetHostId: string;
  targetDeviceId: string;
}

/** The machine in the columns. A device comes without its own kind. */
export const storedTargetOf = ({
  targetKind,
  targetHostId,
  targetDeviceId,
}: StoredTarget): WorkflowTargetRef => {
  if (targetKind === 'virtual-machine')
    return { kind: targetKind, hostId: targetHostId, uuid: targetDeviceId };
  if (targetKind === 'container-workspace')
    return { kind: targetKind, id: targetDeviceId };
  if (targetKind === 'container')
    return { kind: targetKind, name: targetDeviceId };
  return { kind: 'device', id: targetDeviceId };
};

/** A container is kept by its name only, so it is found again once it was recreated. */
export const storedTargetColumns = (
  target: WorkflowTargetRef,
): StoredTarget => {
  switch (target.kind) {
    case 'virtual-machine':
      return {
        targetKind: target.kind,
        targetHostId: target.hostId,
        targetDeviceId: target.uuid,
      };
    case 'container-workspace':
      return {
        targetKind: target.kind,
        targetHostId: containerWorkspaceHostId,
        targetDeviceId: target.id,
      };
    case 'container':
      return {
        targetKind: target.kind,
        targetHostId: containerEngineHostId,
        targetDeviceId: target.name,
      };
    case 'device':
      return {
        targetKind: null,
        targetHostId: deviceHostId,
        targetDeviceId: target.id,
      };
  }
};

/** The same UUID on two hosts is two machines. */
export const isSameTarget = (a: WorkflowTargetRef, b: WorkflowTargetRef) => {
  const [left, right] = [storedTargetColumns(a), storedTargetColumns(b)];
  return (
    left.targetKind === right.targetKind &&
    left.targetHostId === right.targetHostId &&
    left.targetDeviceId === right.targetDeviceId
  );
};
