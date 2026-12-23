import { containerEngineHostId } from '@rebroid/core/automation/target-capabilities';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import type { AutomationTrigger } from '../entities/automation-trigger.entity';
import { deviceHostId } from '../persistence/automation-runs.repository';

type TargetColumns = Pick<
  AutomationTrigger,
  'targetKind' | 'targetHostId' | 'targetDeviceId'
>;

/** The machine a trigger runs on. A device comes without its own kind. */
export const triggerTargetOf = ({
  targetKind,
  targetHostId,
  targetDeviceId,
}: TargetColumns): WorkflowTargetRef => {
  if (targetKind === 'virtual-machine')
    return { kind: targetKind, hostId: targetHostId, uuid: targetDeviceId };
  if (targetKind === 'container')
    return { kind: targetKind, name: targetDeviceId };
  return { kind: 'device', id: targetDeviceId };
};

/** A container is kept by its name only, so the trigger follows it to a recreated one. */
export const triggerTargetColumns = (
  target: WorkflowTargetRef,
): TargetColumns => {
  switch (target.kind) {
    case 'virtual-machine':
      return {
        targetKind: target.kind,
        targetHostId: target.hostId,
        targetDeviceId: target.uuid,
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
  const [left, right] = [triggerTargetColumns(a), triggerTargetColumns(b)];
  return (
    left.targetKind === right.targetKind &&
    left.targetHostId === right.targetHostId &&
    left.targetDeviceId === right.targetDeviceId
  );
};
