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
import type { VirtualMachineTargetRef } from '@rebroid/core/automation/targets';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { RunAutomationStepDto } from '../dto/automation-step-run.dto';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import {
  AutomationRunStartPolicy,
  type AutomationRunTargetOptions,
} from '../runner/automation-runner-options';
import { machineRunOptions } from '../runner/automation-target-request';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { requestedTarget } from './requested-target';

const machineTypeOfTarget = {
  device: 'android',
  'virtual-machine': 'virtual-machine',
} as const satisfies Record<string, WorkflowMachineType>;

/** The provider checks the machine and its owner when the run is admitted. */
const machineOptions = (
  { attachmentId }: RunAutomationStepDto,
  target: VirtualMachineTargetRef,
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

  async run(dto: RunAutomationStepDto) {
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
    { ownerUserId, attachmentId }: RunAutomationStepDto,
    targetDeviceId: string,
  ): Promise<AutomationRunTargetOptions> {
    const device = await this.targetApplications.assertOwnerAccess(
      ownerUserId,
      targetDeviceId,
    );
    if (
      device?.kind === 'external'
        ? !attachmentId || attachmentId !== device.attachmentId
        : attachmentId !== undefined
    ) {
      throw new ConflictException(
        'The verified device attachment has changed.',
      );
    }
    return {
      targetDeviceId,
      targetAttachmentId: attachmentId,
      currentProfileOnly: device?.kind !== 'external',
      startPolicy: AutomationRunStartPolicy.RequireRunning,
    };
  }

  /** The same validation as a saved step: command, fields and timeout. */
  private definitionOf(dto: RunAutomationStepDto, type: WorkflowMachineType) {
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
