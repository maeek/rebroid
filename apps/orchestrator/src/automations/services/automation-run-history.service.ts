import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  ApplicationWorkflowRunDto,
  ApplicationWorkflowRunPageDto,
  ListApplicationWorkflowRunsDto,
} from '../dto/application-workflow-history.dto';
import type {
  ActiveAutomationRunDto,
  WorkflowRunHistoryQueryDto,
} from '../dto/automation-run.dto';
import { AutomationRunStatus } from '../entities/automation-run.entity';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { decodeRunHistoryCursor } from '../persistence/run-history-cursor';
import { AutomationRunDetailsService } from './automation-run-details.service';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';

/** Read models over stored runs: per-workflow history, active runs and per-application history. */
@Injectable()
export class AutomationRunHistoryService {
  constructor(
    private readonly runs: AutomationRunsRepository,
    private readonly mapper: AutomationsDtoMapper,
    private readonly queries: AutomationsQueryService,
    private readonly targetApplications: AutomationTargetApplicationService,
    private readonly details: AutomationRunDetailsService,
    private readonly features: FeatureFlagsService,
  ) {}

  async listRuns(ownerUserId: string, automationId: string, limit?: number) {
    await this.queries.getEntity(ownerUserId, automationId);
    return (
      await this.runs.listForAutomation(ownerUserId, automationId, limit)
    ).map((run) => this.mapper.run(run));
  }

  async listRunHistory(
    ownerUserId: string,
    automationId: string,
    limit?: number,
  ) {
    await this.queries.getEntity(ownerUserId, automationId);
    const rows = await this.runs.listHistoryForAutomation(
      ownerUserId,
      automationId,
      limit,
    );
    return rows.map(({ run, ...counts }) =>
      this.mapper.runHistoryRow(run, counts),
    );
  }

  async searchRunHistory(
    id: string | undefined,
    input: WorkflowRunHistoryQueryDto,
  ) {
    const cursor =
      input.cursor === undefined
        ? undefined
        : decodeRunHistoryCursor(input.cursor);
    if (input.cursor !== undefined && !cursor)
      throw new BadRequestException('The run history cursor is not valid.');
    if (id !== undefined) await this.queries.getEntity(input.ownerUserId, id);
    const page = await this.runs.searchHistory(id, input, cursor);
    return {
      ...page,
      items: page.items.map(({ run, ...counts }) =>
        this.mapper.runHistoryRow(run, counts),
      ),
    };
  }

  async listActiveRuns(ownerUserId: string): Promise<ActiveAutomationRunDto[]> {
    const rows = await this.runs.listActive(ownerUserId);
    const showNames = this.features.isEnabled('feature.workflows');
    return rows.flatMap(({ run, workflowName }) => {
      const {
        id,
        automationId,
        targetDeviceId,
        targetKind,
        status,
        createdAt,
      } = run;
      if (
        status !== AutomationRunStatus.Queued &&
        status !== AutomationRunStatus.Running
      )
        return [];
      return [
        {
          id,
          automationId,
          targetDeviceId,
          ...(targetKind === 'external' && { targetKind }),
          status,
          createdAt: createdAt.toISOString(),
          workflowName: showNames ? workflowName : null,
        },
      ];
    });
  }

  async listApplicationWorkflowRuns({
    ownerUserId,
    targetDeviceId,
    page = 0,
    pageSize = 25,
    q = '',
    automationId,
  }: ListApplicationWorkflowRunsDto): Promise<ApplicationWorkflowRunPageDto> {
    await this.targetApplications.assertOwnerAccess(
      ownerUserId,
      targetDeviceId,
    );
    const { items, total } = await this.runs.listApplicationWorkflows(
      ownerUserId,
      targetDeviceId,
      page,
      pageSize,
      q.trim(),
      automationId,
    );
    return {
      items: items.map(({ run, automationName }) => ({
        id: run.id,
        automationId: run.automationId,
        automationName,
        status: run.status,
        trigger: run.trigger,
        ...(run.draft && { draft: true }),
        createdAt: run.createdAt.toISOString(),
        startedAt: run.startedAt?.toISOString() ?? null,
        completedAt: run.completedAt?.toISOString() ?? null,
      })),
      total,
      pageSize,
    };
  }

  async getApplicationWorkflowRun(
    ownerUserId: string,
    targetDeviceId: string,
    runId: string,
  ): Promise<ApplicationWorkflowRunDto> {
    await this.targetApplications.assertOwnerAccess(
      ownerUserId,
      targetDeviceId,
    );
    const record = await this.runs.findApplicationWorkflow(
      ownerUserId,
      targetDeviceId,
      runId,
    );
    if (!record)
      throw new NotFoundException(
        'Workflow run was not found for this application.',
      );
    return {
      ...(await this.details.runDetails(record.run)),
      automationName: record.automationName,
    };
  }
}
