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
}: TargetColumns): WorkflowTargetRef =>
  targetKind === 'virtual-machine'
    ? { kind: targetKind, hostId: targetHostId, uuid: targetDeviceId }
    : { kind: 'device', id: targetDeviceId };

export const triggerTargetColumns = (
  target: WorkflowTargetRef,
): TargetColumns =>
  target.kind === 'virtual-machine'
    ? {
        targetKind: target.kind,
        targetHostId: target.hostId,
        targetDeviceId: target.uuid,
      }
    : {
        targetKind: null,
        targetHostId: deviceHostId,
        targetDeviceId: target.id,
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
