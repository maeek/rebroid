import type { RunAutomationStep } from '@rebroid/core/contracts/automation-runs';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
} from '@rebroid/core/automation/definition';
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types';
import type {
  ContainerWorkspaceTargetRef,
  VirtualMachineTargetRef,
} from '@rebroid/core/automation/targets';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import {
  AutomationRunStartPolicy,
  type AutomationRunTargetOptions,
} from '../runner/automation-runner-options';
import { machineRunOptions } from '../runner/automation-target-request';
import {
  AutomationTargetApplicationService,
  matchesAttachment,
} from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { requestedTarget } from './requested-target';

const machineTypeOfTarget = {
  device: 'android',
  'virtual-machine': 'virtual-machine',
  'container-workspace': 'container-workspace',
} as const satisfies Record<string, WorkflowMachineType>;

/** The provider checks the machine and its owner when the run is admitted. */
const machineOptions = (
  { attachmentId }: RunAutomationStep,
  target: VirtualMachineTargetRef | ContainerWorkspaceTargetRef,
) => {
  if (attachmentId !== undefined)
    throw new BadRequestException('Only devices take an attachment.');
  return machineRunOptions(target);
};

/** Single workflow steps tried on a machine, outside any stored workflow. A device has to run already. */
@Injectable()
export class AdHocStepRunsService {
  constructor(
    private readonly runner: AutomationRunnerService,
    private readonly definitions: AutomationDefinitionService,
    private readonly targetApplications: AutomationTargetApplicationService,
    private readonly mapper: AutomationsDtoMapper,
  ) {}

  async run(dto: RunAutomationStep) {
    const target = requestedTarget(dto);
    if (!target) throw new BadRequestException('Choose a machine.');
    if (target.kind === 'container')
      throw new BadRequestException('A step cannot be tried on a container.');
    const run = await this.runner.enqueueStepTrial(
      dto.ownerUserId,
      this.definitionOf(dto, machineTypeOfTarget[target.kind]),
      target.kind === 'device'
        ? await this.deviceOptions(dto, target.id)
        : machineOptions(dto, target),
    );
    return this.mapper.run(run);
  }

  private async deviceOptions(
    { ownerUserId, attachmentId }: RunAutomationStep,
    targetDeviceId: string,
  ): Promise<AutomationRunTargetOptions> {
    const device = await this.targetApplications.assertOwnerAccess(
      ownerUserId,
      targetDeviceId,
    );
    if (!matchesAttachment(device, attachmentId)) {
      throw new ConflictException(
        'The verified device attachment has changed.',
      );
    }
    return {
      targetDeviceId,
      targetAttachmentId: attachmentId,
      currentProfileOnly: !device.attachment,
      startPolicy: AutomationRunStartPolicy.RequireRunning,
    };
  }

  /** The same validation as a saved step: command, fields and timeout. */
  private definitionOf(dto: RunAutomationStep, type: WorkflowMachineType) {
    return this.definitions.normalize({
      apiVersion: AUTOMATION_API_VERSION,
      kind: AUTOMATION_KIND,
      metadata: { name: 'Step trial' },
      spec: {
        inputs: [{ key: 'machine', type, required: true }],
        steps: [
          {
            id: 'step',
            uses: dto.uses,
            with: dto.with,
            ...(dto.timeoutMs !== undefined && { timeoutMs: dto.timeoutMs }),
          },
        ],
      },
    });
  }
}
