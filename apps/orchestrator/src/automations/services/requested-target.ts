import { BadRequestException } from '@nestjs/common';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';

/** The target a request names: in `target`, or a device by its id alone. */
export const requestedTarget = ({
  target,
  targetDeviceId,
}: {
  target?: WorkflowTargetRef;
  targetDeviceId?: string | null;
}): WorkflowTargetRef | undefined => {
  if (target && targetDeviceId)
    throw new BadRequestException(
      'Choose either target or targetDeviceId, not both.',
    );
  if (target) return target;
  return targetDeviceId ? { kind: 'device', id: targetDeviceId } : undefined;
};
