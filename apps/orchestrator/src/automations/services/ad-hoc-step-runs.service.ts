import { ConflictException, Injectable } from '@nestjs/common';
import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
} from '@rebroid/core/automation/definition';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { RunAutomationStepDto } from '../dto/automation-step-run.dto';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { AutomationRunStartPolicy } from '../runner/automation-runner-options';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';

/** Single workflow steps tried on a device that is already running, outside any stored workflow. */
@Injectable()
export class AdHocStepRunsService {
  constructor(
    private readonly runner: AutomationRunnerService,
    private readonly definitions: AutomationDefinitionService,
    private readonly targetApplications: AutomationTargetApplicationService,
    private readonly mapper: AutomationsDtoMapper,
  ) {}

  async run(dto: RunAutomationStepDto) {
    const device = await this.targetApplications.assertOwnerAccess(
      dto.ownerUserId,
      dto.targetDeviceId,
    );
    if (
      device?.kind === 'external'
        ? !dto.attachmentId || dto.attachmentId !== device.attachmentId
        : dto.attachmentId !== undefined
    ) {
      throw new ConflictException(
        'The verified device attachment has changed.',
      );
    }
    // The same validation as a saved step: command, fields and timeout.
    const definition = this.definitions.normalize({
      apiVersion: AUTOMATION_API_VERSION,
      kind: AUTOMATION_KIND,
      metadata: { name: 'Step trial' },
      spec: {
        inputs: [{ key: 'machine', type: 'android', required: true }],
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
    const run = await this.runner.enqueueStepTrial(
      dto.ownerUserId,
      definition,
      {
        targetDeviceId: dto.targetDeviceId,
        targetAttachmentId: dto.attachmentId,
        currentProfileOnly: device?.kind !== 'external',
        startPolicy: AutomationRunStartPolicy.RequireRunning,
      },
    );
    return this.mapper.run(run);
  }
}
