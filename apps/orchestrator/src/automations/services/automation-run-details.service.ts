import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AutomationRunEventDto,
  AutomationRunEventPageDto,
  AutomationRunEventStreamTokenDto,
} from '../dto/automation-run-event.dto';
import {
  AutomationRun,
  AutomationRunStatus,
} from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunEventStreamService } from '../events/automation-run-event-stream.service';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';

/** One owned run: its detail, cancellation, shortcut viewer result and event reads. */
@Injectable()
export class AutomationRunDetailsService {
  constructor(
    private readonly runs: AutomationRunsRepository,
    private readonly runner: AutomationRunnerService,
    private readonly events: AutomationRunEventBus,
    private readonly eventStream: AutomationRunEventStreamService,
    private readonly mapper: AutomationsDtoMapper,
    private readonly targetApplications: AutomationTargetApplicationService,
  ) {}

  async getRun(ownerUserId: string, id: string) {
    return this.runDetails(await this.getOwnedRun(ownerUserId, id));
  }

  async runDetails(run: AutomationRun) {
    const result = this.mapper.run(run);
    if (run.status !== AutomationRunStatus.Failed) return result;
    const failure = await this.events.findFailureDetails(
      run.ownerUserId,
      run.id,
    );
    return { ...result, ...failure };
  }

  async assertShortcutViewerTarget(
    ownerUserId: string,
    runId: string,
    targetDeviceId: string,
  ) {
    const run = await this.runs.findMetadataByOwnerAndId(ownerUserId, runId);
    if (
      !run?.shortcutId ||
      run.targetDeviceId !== targetDeviceId ||
      run.targetKind === 'external'
    ) {
      throw new NotFoundException('Shortcut run not found for this app.');
    }
    if (run.status !== AutomationRunStatus.Success || !run.shortcutRuntimeKey) {
      throw new ConflictException(
        'The shortcut has no completed viewer result.',
      );
    }
    await this.targetApplications.assertShortcutRuntime(
      ownerUserId,
      targetDeviceId,
      run.shortcutRuntimeKey,
    );
  }

  async cancelRun(ownerUserId: string, id: string) {
    const canceled = await this.runner.cancel(ownerUserId, id);
    const run = await this.runs.findByOwnerAndId(ownerUserId, id);
    return this.mapper.run(run ?? canceled);
  }

  async listRunConversationEvents(
    ownerUserId: string,
    runId: string,
  ): Promise<AutomationRunEventDto[]> {
    await this.assertOwnedRun(ownerUserId, runId);
    return this.events.listConversationEvents(ownerUserId, [runId]);
  }

  async listRunEventPage(
    ownerUserId: string,
    runId: string,
    after: number,
  ): Promise<AutomationRunEventPageDto> {
    await this.assertOwnedRun(ownerUserId, runId);
    return this.events.listPage(ownerUserId, runId, after);
  }

  async createRunEventStreamToken(
    ownerUserId: string,
    runId: string,
  ): Promise<AutomationRunEventStreamTokenDto> {
    await this.assertOwnedRun(ownerUserId, runId);
    return this.eventStream.createSubscribeToken(ownerUserId, runId);
  }

  private async getOwnedRun(ownerUserId: string, id: string) {
    const run = await this.runs.findByOwnerAndId(ownerUserId, id);
    if (!run) {
      throw new NotFoundException(`Automation run "${id}" was not found.`);
    }
    return run;
  }

  private async assertOwnedRun(ownerUserId: string, id: string) {
    if (!(await this.runs.existsForOwner(ownerUserId, id))) {
      throw new NotFoundException(`Automation run "${id}" was not found.`);
    }
  }
}
