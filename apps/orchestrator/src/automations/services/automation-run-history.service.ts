import type {
  ActiveAutomationRun,
  ApplicationWorkflowRun,
  ApplicationWorkflowRunPage,
  ApplicationWorkflowRunsQuery,
  ApplicationWorkflowScope,
  BusyMachine,
  BusyMachinesQuery,
  WorkflowRunHistoryQuery,
} from '@rebroid/core/contracts/automation-runs';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { containerWorkspaceHostId } from '@rebroid/core/automation/target-capabilities';
import {
  containerWorkspaceTargetSchema,
  virtualMachineTargetSchema,
} from '@rebroid/core/automation/targets';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  WORKFLOW_TARGETS,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { machineRunDriverOf } from '../contracts/automation-run-kind';
import { AutomationRunStatus } from '../entities/automation-run.entity';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { decodeRunHistoryCursor } from '../persistence/run-history-cursor';
import { AutomationRunDetailsService } from './automation-run-details.service';
import {
  AutomationsDtoMapper,
  machineOf,
} from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';
import { storedTargetColumns } from '@rebroid/core/automation/stored-target';

const historyTarget = (targetDeviceId: string, targetHostId?: string) => {
  if (targetHostId === undefined)
    return { kind: 'device' as const, id: targetDeviceId };
  if (targetHostId === containerWorkspaceHostId) {
    const workspace = containerWorkspaceTargetSchema.safeParse({
      kind: 'container-workspace',
      id: targetDeviceId,
    });
    if (!workspace.success)
      throw new BadRequestException('The container workspace is not valid.');
    return workspace.data;
  }
  const machine = virtualMachineTargetSchema.safeParse({
    kind: 'virtual-machine',
    hostId: targetHostId,
    uuid: targetDeviceId,
  });
  if (!machine.success)
    throw new BadRequestException('The virtual machine is not valid.');
  return machine.data;
};

/** Read models over stored runs: per-workflow history, active runs and per-application history. */
@Injectable()
export class AutomationRunHistoryService {
  constructor(
    private readonly runs: AutomationRunsRepository,
    private readonly mapper: AutomationsDtoMapper,
    private readonly queries: AutomationsQueryService,
    @Inject(WORKFLOW_TARGETS) private readonly targets: WorkflowTargetsPort,
    private readonly details: AutomationRunDetailsService,
    private readonly features: FeatureFlagsService,
  ) {}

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
    input: WorkflowRunHistoryQuery,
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

  async listActiveRuns(ownerUserId: string): Promise<ActiveAutomationRun[]> {
    const rows = await this.runs.listActive(ownerUserId);
    const showNames = this.features.isEnabled('feature.workflows');
    return rows.flatMap(({ run, workflowName }) => {
      const { id, automationId, status, createdAt } = run;
      if (
        status !== AutomationRunStatus.Queued &&
        status !== AutomationRunStatus.Running
      )
        return [];
      return [
        {
          id,
          automationId,
          ...machineOf(run),
          status,
          createdAt: createdAt.toISOString(),
          workflowName: showNames ? workflowName : null,
        },
      ];
    });
  }

  /** The machines in a run. Of another account's run only that it is there. */
  async listBusyMachines({
    ownerUserId,
    scope,
  }: BusyMachinesQuery): Promise<BusyMachine[]> {
    const rows = await this.runs.listActive(
      scope === 'all' ? undefined : ownerUserId,
      'all',
    );
    const showNames = this.features.isEnabled('feature.workflows');
    return rows.flatMap(({ run, workflowName }) => {
      const machine = machineOf(run);
      if (!machine) return [];
      return [
        {
          ...machine,
          run:
            run.ownerUserId === ownerUserId
              ? {
                  id: run.id,
                  automationId: run.automationId,
                  workflowName: showNames ? workflowName : null,
                  driver: machineRunDriverOf(run),
                }
              : null,
        },
      ];
    });
  }

  /** The machine whose history is asked for, once its provider says that the account owns it. */
  private async ownedTarget({
    ownerUserId,
    targetDeviceId,
    targetHostId,
  }: ApplicationWorkflowScope) {
    const target = historyTarget(targetDeviceId, targetHostId);
    const provider = this.targets.providerOf(target.kind);
    if (!provider.find)
      throw new BadRequestException('This kind of machine has no owner.');
    await provider.find(target, ownerUserId);
    return storedTargetColumns(target);
  }

  async listApplicationWorkflowRuns({
    page = 0,
    pageSize = 25,
    q = '',
    automationId,
    ...scope
  }: ApplicationWorkflowRunsQuery): Promise<ApplicationWorkflowRunPage> {
    const { items, total } = await this.runs.listApplicationWorkflows(
      scope.ownerUserId,
      await this.ownedTarget(scope),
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
        ...(run.parentRunId && { parentRunId: run.parentRunId }),
        createdAt: run.createdAt.toISOString(),
        startedAt: run.startedAt?.toISOString() ?? null,
        completedAt: run.completedAt?.toISOString() ?? null,
      })),
      total,
      pageSize,
    };
  }

  async getApplicationWorkflowRun(
    scope: ApplicationWorkflowScope,
    runId: string,
  ): Promise<ApplicationWorkflowRun> {
    const record = await this.runs.findApplicationWorkflow(
      scope.ownerUserId,
      await this.ownedTarget(scope),
      runId,
    );
    if (!record)
      throw new NotFoundException(
        'Workflow run was not found for this machine.',
      );
    return {
      ...(await this.details.runDetails(record.run)),
      automationName: record.automationName,
    };
  }
}
