import type { RunAutomationSteps } from '@rebroid/core/contracts/automation-runs';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  requestSources,
  type RequestSource,
} from '@rebroid/core/access/headers';
import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
} from '@rebroid/core/automation/definition';
import {
  targetMachineTypes,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import { offersAll } from '@rebroid/core/automation/target-capabilities';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import {
  AutomationRunStartPolicy,
  type AutomationRunTargetOptions,
} from '../runner/automation-runner-options';
import { machineRunOptions } from '../runner/automation-target-request';
import { markOfRun } from './assistant-mark';
import {
  AutomationTargetApplicationService,
  matchesAttachment,
} from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { requestedTarget } from './requested-target';

const picture = { id: 'picture', uses: 'screen.capture', with: {} };

/** Whether to add a picture of the end, which the last step may have taken already. */
const needsPicture = (
  { steps, endWithPicture = false }: RunAutomationSteps,
  { kind }: WorkflowTargetRef,
) =>
  endWithPicture &&
  offersAll(kind, ['screen']) &&
  steps.at(-1)?.uses !== picture.uses;

/** The provider checks the machine and its owner when the run is admitted. */
const machineOptions = (
  { attachmentId }: RunAutomationSteps,
  target: Exclude<WorkflowTargetRef, { kind: 'device' }>,
) => {
  if (attachmentId !== undefined)
    throw new BadRequestException('Only devices take an attachment.');
  return machineRunOptions(target);
};

/**
 * Workflow steps run on a machine outside any stored workflow: one that a person tries, or a few that an AI assistant
 * sends with its API token. A device has to run already.
 */
@Injectable()
export class AdHocStepRunsService {
  constructor(
    private readonly runner: AutomationRunnerService,
    private readonly definitions: AutomationDefinitionService,
    private readonly targetApplications: AutomationTargetApplicationService,
    private readonly mapper: AutomationsDtoMapper,
  ) {}

  async run(
    dto: RunAutomationSteps,
    askedBy: RequestSource = requestSources.token,
  ) {
    const target = requestedTarget(dto);
    if (!target) throw new BadRequestException('Choose a machine.');
    const endsWithPicture = needsPicture(dto, target);
    const run = await this.runner.enqueueSteps(
      dto.ownerUserId,
      this.definitionOf(dto, targetMachineTypes[target.kind], endsWithPicture),
      {
        ...markOfRun(askedBy),
        ...(endsWithPicture && { endsWithPicture }),
        ...(target.kind === 'device'
          ? await this.deviceOptions(dto, target.id)
          : machineOptions(dto, target)),
        ...(dto.apiTokenId && { apiGrant: { apiTokenId: dto.apiTokenId } }),
      },
    );
    return this.mapper.run(run);
  }

  private async deviceOptions(
    { ownerUserId, attachmentId }: RunAutomationSteps,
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

  /** The same validation as saved steps: command, fields and timeout. */
  private definitionOf(
    dto: RunAutomationSteps,
    type: WorkflowMachineType,
    endsWithPicture: boolean,
  ) {
    return this.definitions.normalize({
      apiVersion: AUTOMATION_API_VERSION,
      kind: AUTOMATION_KIND,
      metadata: { name: 'Step trial' },
      spec: {
        inputs: [{ key: 'machine', type, required: true }],
        steps: [
          ...dto.steps.map(
            ({ uses, with: input, timeoutMs, onFailure }, index) => ({
              id: `step-${index + 1}`,
              uses,
              with: input,
              ...(timeoutMs !== undefined && { timeoutMs }),
              ...(onFailure && { onFailure }),
            }),
          ),
          // In the definition, so that web is asked whether the account may take it.
          ...(endsWithPicture ? [{ ...picture, onFailure: 'continue' }] : []),
        ],
      },
    });
  }
}
