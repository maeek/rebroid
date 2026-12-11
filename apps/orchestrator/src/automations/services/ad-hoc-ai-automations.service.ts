import { ConflictException, Injectable } from '@nestjs/common';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { AutomationAiDefinitionFactory } from '../ai/automation-ai-definition.factory';
import { AutomationAiSuggestionsService } from '../ai/automation-ai-suggestions.service';
import {
  RunAdHocAiAutomationDto,
  SuggestAdHocAiPromptsDto,
} from '../dto/automation-ai-run.dto';
import { AutomationRunEventDto } from '../dto/automation-run-event.dto';
import {
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { AutomationStartPolicy } from '../entities/automation-trigger.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { toAutomationRunStartPolicy } from '../runner/automation-runner-policy';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';

/** Device-agent prompts that run without a stored workflow, and their per-target conversation. */
@Injectable()
export class AdHocAiAutomationsService {
  constructor(
    private readonly runs: AutomationRunsRepository,
    private readonly runner: AutomationRunnerService,
    private readonly events: AutomationRunEventBus,
    private readonly mapper: AutomationsDtoMapper,
    private readonly targetApplications: AutomationTargetApplicationService,
    private readonly aiDefinitions: AutomationAiDefinitionFactory,
    private readonly aiSuggestions: AutomationAiSuggestionsService,
    private readonly features: FeatureFlagsService,
  ) {}

  async runAdHocAi(dto: RunAdHocAiAutomationDto) {
    const device = await this.targetApplications.assertOwnerAccess(
      dto.ownerUserId,
      dto.targetDeviceId,
    );
    if (
      device?.kind === 'external' &&
      (!dto.attachmentId || dto.attachmentId !== device.attachmentId)
    ) {
      throw new ConflictException(
        'Open the verified attachment before sending a device-agent prompt.',
      );
    }
    const definition = this.aiDefinitions.create({
      name: 'Ad-hoc AI automation',
      prompt: dto.prompt,
      conversation: dto.conversation,
      providerId: dto.providerId,
      modelId: dto.modelId,
      visionProviderId: dto.visionProviderId,
      visionModelId: dto.visionModelId,
      clientMessageId: dto.clientMessageId,
      capabilities: dto.capabilities,
      agentMode: dto.agentMode,
      rawShellPolicy: dto.rawShellPolicy,
      maxActions: dto.maxActions,
      timeoutMs: dto.timeoutMs,
    });
    const run = await this.runner.enqueueEphemeral(
      dto.ownerUserId,
      definition,
      AutomationRunTrigger.Manual,
      {
        targetDeviceId: dto.targetDeviceId,
        targetAttachmentId: dto.attachmentId,
        targetProfileMode: dto.profileMode,
        targetProfileName: dto.profileName?.trim() || null,
        currentProfileOnly:
          dto.startPolicy !== AutomationStartPolicy.StartIfNeeded,
        startPolicy: toAutomationRunStartPolicy(
          dto.startPolicy ?? AutomationStartPolicy.RequireRunning,
        ),
      },
      { prompt: dto.prompt.trim(), clientMessageId: dto.clientMessageId },
    );
    return this.mapper.run(run);
  }

  async suggestAdHocAiPrompts(dto: SuggestAdHocAiPromptsDto) {
    const device = await this.targetApplications.assertOwnerAccess(
      dto.ownerUserId,
      dto.targetDeviceId,
    );
    const external = device?.kind === 'external';
    if (external) this.features.assertEnabled('feature.external-devices');
    if (
      external &&
      (!dto.attachmentId || dto.attachmentId !== device.attachmentId)
    ) {
      throw new ConflictException(
        'Open the verified attachment before requesting device-agent suggestions.',
      );
    }
    return this.aiSuggestions.suggest(dto, external);
  }

  async listAdHocAiRuns(
    ownerUserId: string,
    targetDeviceId: string,
    limit?: number,
    attachmentId?: string,
  ) {
    await this.targetApplications.assertOwnerAccess(
      ownerUserId,
      targetDeviceId,
    );
    return (
      await this.runs.listAdHocAiForTarget(
        ownerUserId.trim(),
        targetDeviceId,
        limit,
        attachmentId,
      )
    ).map((run) => this.mapper.run(run));
  }

  async listAdHocAiRunHistory(
    ownerUserId: string,
    targetDeviceId: string,
    limit?: number,
    attachmentId?: string,
  ) {
    const runs = await this.listAdHocAiRuns(
      ownerUserId,
      targetDeviceId,
      limit,
      attachmentId,
    );
    const events = await this.events.listConversationEvents(
      ownerUserId.trim(),
      runs.map((run) => run.id),
    );
    const byRun = new Map<string, AutomationRunEventDto[]>();
    for (const event of events) {
      const group = byRun.get(event.runId);
      if (group) group.push(event);
      else byRun.set(event.runId, [event]);
    }
    return runs.map((run) => ({ run, events: byRun.get(run.id) ?? [] }));
  }

  async clearAdHocAiRuns(
    ownerUserId: string,
    targetDeviceId: string,
    attachmentId?: string,
  ) {
    const device = await this.targetApplications.assertOwnerAccess(
      ownerUserId,
      targetDeviceId,
    );
    if (
      device?.kind === 'external' &&
      (!attachmentId || attachmentId !== device.attachmentId)
    )
      throw new ConflictException(
        'Select the current device attachment to clear its conversation.',
      );
    const runs = await this.runs.listAllAdHocAiForTarget(
      ownerUserId.trim(),
      targetDeviceId,
      attachmentId,
    );
    for (const run of runs) {
      if (
        run.status === AutomationRunStatus.Queued ||
        run.status === AutomationRunStatus.Running
      ) {
        await this.runner.cancel(ownerUserId, run.id);
      }
    }
    const runIds = runs.map((run) => run.id);
    return { cleared: await this.runs.deleteByIds(ownerUserId, runIds) };
  }
}
