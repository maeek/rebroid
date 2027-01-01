import { ConflictException } from '@nestjs/common';
import { deviceBusy } from '@rebroid/core/automation/run-failures';
import { errorBody } from '../../common/errors/error-body';
import type { WorkflowTargetsPort } from '../../workflow-targets/contracts/workflow-targets.port';
import type { AdmittedRun } from './automation-run-admission.service';
import { workflowTargetOf } from './automation-target-request';

/** Another run has the machine. */
export class MachineBusyError extends ConflictException {}

export const machineBusyError = (
  targets: Pick<WorkflowTargetsPort, 'providerOf'>,
  { options, record: { targetDeviceId } }: AdmittedRun,
) => {
  const { busyMessage } = targets.providerOf(
    workflowTargetOf(targetDeviceId, options).kind,
  );
  return new MachineBusyError(
    busyMessage
      ? errorBody('workflow_machine_busy', busyMessage, { statusCode: 409 })
      : deviceBusy(targetDeviceId),
  );
};
