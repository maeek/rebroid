import type {
  ApiRunRequest,
  RunAutomation,
} from '@rebroid/core/contracts/automation-runs';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  requestSources,
  type RequestSource,
} from '@rebroid/core/access/headers';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import type { AutomationRunTargetOptions } from '../runner/automation-runner-options';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import { AutomationStartPolicy } from '../entities/automation-trigger.entity';
import { PriorApiRun, type ApiRunGrant } from '../persistence/api-run-receipt';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { toAutomationRunStartPolicy } from '../runner/automation-runner-policy';
import { machineRunOptions } from '../runner/automation-target-request';
import { markOfRun } from './assistant-mark';
import {
  AutomationTargetApplicationService,
  matchesAttachment,
} from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';
import { requestedTarget } from './requested-target';
import { targetNouns } from '@rebroid/core/automation/machine-types';
import { sentenceStart } from '@rebroid/core/text/sentence-start';
import { errorBody } from '../../common/errors/error-body';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import { refuseMachineKeys } from '../definition/workflow-inputs';

/** Admits manual and API runs of a stored workflow against the verified target. */
@Injectable()
export class AutomationRunRequestsService {
  constructor(
    private readonly runs: AutomationRunsRepository,
    private readonly runner: AutomationRunnerService,
    private readonly mapper: AutomationsDtoMapper,
    private readonly queries: AutomationsQueryService,
    private readonly targetApplications: AutomationTargetApplicationService,
    private readonly definitions: AutomationDefinitionService,
  ) {}

  async runFromApi(
    id: string,
    dto: ApiRunRequest,
    askedBy: RequestSource = requestSources.token,
  ) {
    if (
      dto.shortcutInvocation ||
      Boolean(dto.deliveryKey) !== Boolean(dto.requestDigest)
    )
      throw new BadRequestException('Invalid API invocation.');
    const grant = {
      apiTokenId: dto.apiTokenId,
      deliveryKey: dto.deliveryKey,
      requestDigest: dto.requestDigest,
    };
    // The web boundary reauthorizes each request. Recover its receipt before validating new defaults.
    if (grant.deliveryKey) {
      const prior = await this.runs.readApiReceipt(dto.ownerUserId, grant);
      if (prior) return { id: prior };
    }
    try {
      const run = await this.run(dto.ownerUserId, id, dto, askedBy, grant);
      return { id: run.id };
    } catch (error) {
      if (error instanceof PriorApiRun) return { id: error.runId };
      throw error;
    }
  }

  async run(
    ownerUserId: string,
    id: string,
    dto: RunAutomation,
    askedBy: RequestSource = requestSources.token,
    apiGrant?: ApiRunGrant,
  ) {
    if (dto.useCurrentProfile && (dto.profileMode || dto.profileName)) {
      throw new BadRequestException(
        'Choose either the current profile or a named profile.',
      );
    }
    if (apiGrant && dto.draftYaml !== undefined)
      throw new BadRequestException('API runs use the saved workflow.');
    const automation = await this.queries.getEntity(ownerUserId, id);
    // A draft goes through the same validation as saving it.
    const draftDefinition =
      dto.draftYaml === undefined
        ? undefined
        : this.definitions.parseYaml(dto.draftYaml);
    const definition =
      draftDefinition ??
      readStoredAutomationDefinition(automation.definitionJson);
    if (dto.inputs) refuseMachineKeys(definition, dto.inputs);
    // Compare against the same snapshot the runner uses to classify and redact inputs.
    if (
      (Object.keys(dto.inputs ?? {}).length > 0 && dto.inputRevision == null) ||
      (dto.inputRevision !== undefined &&
        dto.inputRevision !== automation.inputRevision)
    ) {
      throw new ConflictException(
        errorBody(
          'workflow_inputs_changed',
          'Workflow inputs changed. Review the current fields and enter the values again.',
        ),
      );
    }
    const run = await this.runner.enqueue(
      automation,
      apiGrant ? AutomationRunTrigger.Api : AutomationRunTrigger.Manual,
      {
        ...(apiGrant && { apiGrant }),
        ...(dto.inputs !== undefined && { inputs: dto.inputs }),
        ...(draftDefinition && { draftDefinition }),
        ...markOfRun(askedBy),
        ...(await this.targetOptions(ownerUserId, definition, dto, apiGrant)),
      },
    );
    return this.mapper.run(run);
  }

  private targetOptions(
    ownerUserId: string,
    definition: AutomationDefinition,
    dto: RunAutomation,
    apiGrant: ApiRunGrant | undefined,
  ) {
    const target = requestedTarget(dto);
    // Without a machine, admission has the workflow hold itself.
    if (!target && machineTypeOf(definition) === null)
      return withoutDeviceOptions('A workflow without a machine', dto);
    if (target && target.kind !== 'device') return machineOptions(target, dto);
    return this.deviceOptions(ownerUserId, target?.id, dto, apiGrant);
  }

  private async deviceOptions(
    ownerUserId: string,
    targetDeviceId: string | null | undefined,
    dto: RunAutomation,
    apiGrant: ApiRunGrant | undefined,
  ): Promise<AutomationRunTargetOptions> {
    const device = await this.targetApplications.assertOwnerAccess(
      ownerUserId,
      targetDeviceId,
    );
    if (dto.useCurrentProfile && device.attachment) {
      throw new BadRequestException(
        'External devices do not support managed profiles.',
      );
    }
    // An API run may leave the attachment out when the owner lets workflows connect the device.
    const connectsForRun =
      apiGrant !== undefined &&
      device.attachment?.connectsForRuns === true &&
      dto.attachmentId === undefined;
    if (
      apiGrant &&
      device.attachment &&
      !connectsForRun &&
      dto.attachmentId === undefined
    )
      throw new ConflictException(
        'Connect and verify this device before you run the workflow.',
      );
    if (!connectsForRun && !matchesAttachment(device, dto.attachmentId)) {
      throw new ConflictException(
        'The verified device attachment has changed.',
      );
    }
    return {
      targetDeviceId,
      targetAttachmentId: dto.attachmentId,
      targetProfileMode: dto.profileMode,
      targetProfileName: dto.profileName?.trim() || null,
      ...(dto.useCurrentProfile && { currentProfileOnly: true }),
      ...(dto.shortcutInvocation && {
        shortcutInvocation: dto.shortcutInvocation,
      }),
      startPolicy: toAutomationRunStartPolicy(
        dto.startPolicy ?? AutomationStartPolicy.RequireRunning,
      ),
    };
  }
}

/** The machine is found and checked by its provider when the run is queued. */
const machineOptions = (
  target: Exclude<WorkflowTargetRef, { kind: 'device' }>,
  dto: RunAutomation,
): AutomationRunTargetOptions => ({
  ...machineRunOptions(target),
  ...withoutDeviceOptions(sentenceStart(targetNouns[target.kind]), dto),
});

/** Refuses what only a device takes. */
const withoutDeviceOptions = (
  subject: string,
  dto: RunAutomation,
): AutomationRunTargetOptions => {
  if (
    dto.attachmentId !== undefined ||
    dto.profileMode ||
    dto.profileName ||
    dto.useCurrentProfile ||
    dto.startPolicy === AutomationStartPolicy.StartIfNeeded
  )
    throw new BadRequestException(
      `${subject} takes no attachment, profile or startup options.`,
    );
  return dto.shortcutInvocation
    ? { shortcutInvocation: dto.shortcutInvocation }
    : {};
};
