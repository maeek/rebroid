import { deviceHostId } from '@rebroid/core/automation/stored-target';
import type { WorkflowRunHistoryQuery } from '@rebroid/core/contracts/automation-runs';
import { parseAutomationGridSort } from '@rebroid/core/automation/grid-sort';
import { readApiRunReceipt, type ApiRunGrant } from './api-run-receipt';
import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  In,
  Repository,
  type SelectQueryBuilder,
} from 'typeorm';
import {
  adHocAiAutomationIdPrefix,
  adHocAutomationIdPrefix,
} from '../contracts/automation-run-kind';
import type { WorkflowHistoryMaintenancePort } from '../contracts/workflow-history-maintenance.port';
import {
  AUTOMATION_WRITE_QUEUE,
  type AutomationWriteQueue,
} from './automation-write-queue';
import { Automation } from '../entities/automation.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import { AutomationRun } from '../entities/automation-run.entity';
import {
  encodeRunHistoryCursor,
  type RunHistoryCursor,
} from './run-history-cursor';

const adHocAiPattern = `${adHocAiAutomationIdPrefix}%`;
// The run-kind expression is also a key in SQLite's history indexes.
const adHocRunKind = `(run.automationId LIKE '${adHocAutomationIdPrefix}%')`;
// The run history's default order, and the last key of its index.
const runStart = 'julianday(coalesce(run.startedAt, run.createdAt))';
const historyBatchSize = 250;
/** The same UUID on two hosts is two machines. */
type MachineColumns = Pick<AutomationRun, 'targetHostId' | 'targetDeviceId'>;
// This expression and predicate match the retention index in the initial schema.
// Retention covers workflow runs and ad hoc AI conversation runs alike.
const finishTime =
  "strftime('%Y-%m-%d %H:%M:%f', COALESCE(completedAt, updatedAt))";
const finishedRun = "status IN ('success', 'failed', 'canceled')";
// Written out: SQLite uses the partial index of active runs only when it sees the
// statuses themselves, and with bound parameters it reads the whole history.
const activeRun = "run.status IN ('queued', 'running')";

async function deleteHistoryBatch(
  manager: EntityManager,
  ids: string[],
  ownerUserId?: string,
) {
  const owner = ownerUserId === undefined ? {} : { ownerUserId };
  await manager.delete(AutomationRunEvent, { ...owner, runId: In(ids) });
  // Step results and events cascade with their run. Databases created before the
  // event foreign key existed still need the explicit event delete in this transaction.
  return (
    (await manager.delete(AutomationRun, { ...owner, id: In(ids) })).affected ??
    0
  );
}

export const latestAutomationRunId = (
  foreignKey: 'automationId' | 'automationTriggerId',
) => `SELECT latest.id FROM automation_runs latest
      WHERE latest.ownerUserId = resource.ownerUserId AND latest.${foreignKey} = resource.id
      ORDER BY latest.createdAt DESC, latest.rowid DESC LIMIT 1`;

@Injectable()
export class AutomationRunsRepository implements WorkflowHistoryMaintenancePort {
  constructor(
    @InjectRepository(AutomationRun)
    private readonly runs: Repository<AutomationRun>,
    @Inject(AUTOMATION_WRITE_QUEUE)
    private readonly queue: AutomationWriteQueue,
  ) {}

  findById(id: string) {
    return this.runs.findOneBy({ id });
  }

  readApiReceipt(owner: string, grant: ApiRunGrant) {
    return readApiRunReceipt(this.runs.manager, owner, grant);
  }

  findShortcutInvocation(ownerUserId: string, invocationKey: string) {
    return this.runs.findOneBy({ ownerUserId, invocationKey });
  }

  listAllActive() {
    return this.runs
      .createQueryBuilder('run')
      .select('run.id')
      .where(activeRun)
      .orderBy('run.createdAt', 'ASC')
      .getMany();
  }

  private historyQuery(ownerUserId: string, automationId?: string) {
    const query = this.runs.createQueryBuilder('run').where({ ownerUserId });
    if (automationId !== undefined)
      query.andWhere('run.automationId = :automationId', { automationId });
    // Compared, not negated: SQLite then finds the runs in the index.
    else query.andWhere(`${adHocRunKind} = 0`);
    return query.select([
      'run.id',
      'run.automationId',
      'run.targetDeviceId',
      'run.targetHostId',
      'run.targetKind',
      'run.targetAttachmentId',
      'run.targetProfileMode',
      'run.targetProfileName',
      'run.trigger',
      'run.draft',
      'run.status',
      'run.startedAt',
      'run.completedAt',
      'run.createdAt',
      'run.error',
    ]);
  }

  listHistoryForAutomation(
    ownerUserId: string,
    automationId: string,
    limit = 50,
  ) {
    return this.historyRows(
      this.historyQuery(ownerUserId, automationId)
        .orderBy('run.createdAt', 'DESC')
        .addOrderBy('run.rowid', 'DESC')
        .limit(Math.max(1, Math.min(Math.trunc(limit), 100))),
    );
  }

  async searchHistory(
    automationId: string | undefined,
    input: WorkflowRunHistoryQuery,
    cursor?: RunHistoryCursor,
  ) {
    // Every page reads the snapshot the first one saw, so runs that start meanwhile cannot shift the offset.
    const before = cursor?.before ?? (await this.latestRowid());
    const query = this.historyQuery(input.ownerUserId, automationId).andWhere(
      'run.rowid <= :before',
      { before },
    );
    if (input.status)
      query.andWhere('run.status = :status', { status: input.status });
    if (input.trigger)
      query.andWhere('run.trigger = :trigger', { trigger: input.trigger });
    if (input.targetDeviceId)
      query.andWhere({
        targetDeviceId: input.targetDeviceId,
        targetHostId: input.targetHostId ?? deviceHostId,
      });
    const search = input.q?.trim().toLowerCase();
    if (search)
      query.andWhere(
        `(instr(rebroid_lower(concat_ws(' ', run.id, run.targetDeviceId, run.error)), :q) > 0
        OR (run.targetHostId = :deviceHostId AND run.targetDeviceId IN (SELECT value FROM json_each(:matches)))
        OR (run.targetHostId, run.targetDeviceId) IN (SELECT json_extract(value, '$.hostId'), json_extract(value, '$.uuid') FROM json_each(:machines)))`,
        {
          deviceHostId,
          q: search,
          matches: JSON.stringify(input.matchingTargetIds ?? []),
          machines: JSON.stringify(input.matchingVirtualMachines ?? []),
        },
      );
    const total = await query.getCount();
    const pageSize = input.pageSize ?? 50;
    const page = cursor
      ? Math.floor(cursor.offset / pageSize) + 1
      : Math.min(input.page ?? 1, Math.max(1, Math.ceil(total / pageSize)));
    const offset = cursor?.offset ?? (page - 1) * pageSize;
    const columns: Record<string, string> = {
      startedAt: runStart,
      trigger: 'run.trigger',
      target: 'run.targetDeviceId',
      status: 'run.status',
      steps:
        '(SELECT count(*) FROM automation_run_step_results result WHERE result.runId = run.id)',
      duration: 'julianday(run.completedAt) - julianday(run.startedAt)',
    };
    for (const { id, desc } of parseAutomationGridSort(input.sort, 'runs')) {
      query.addOrderBy(columns[id], desc ? 'DESC' : 'ASC');
    }
    const items = await this.historyRows(
      query.addOrderBy('run.rowid', 'DESC').limit(pageSize).offset(offset),
    );
    const loaded = offset + items.length;
    const nextCursor =
      items.length > 0 && loaded < total
        ? encodeRunHistoryCursor({ before, offset: loaded })
        : null;
    return { items, total, page, pageSize, nextCursor };
  }

  private async latestRowid() {
    const row = await this.runs
      .createQueryBuilder('run')
      .select('max(run.rowid)', 'latest')
      .getRawOne<{ latest: number | null }>();
    return row?.latest ?? 0;
  }

  /** Counts the steps of the rows it read only: in the same query, SQLite counts those of every run it sorts. */
  private async historyRows(query: SelectQueryBuilder<AutomationRun>) {
    const entities = await query.getMany();
    if (!entities.length) return [];
    const counts = await this.runs.manager.query<
      {
        runId: string;
        stepCount: number;
        completedSteps: number;
        failedSteps: number;
      }[]
    >(
      `SELECT runId, count(*) AS stepCount,
         count(*) FILTER (WHERE json_extract(resultJson, '$.status') = 'success') AS completedSteps,
         count(*) FILTER (WHERE json_extract(resultJson, '$.status') = 'failed') AS failedSteps
       FROM automation_run_step_results
       WHERE runId IN (SELECT value FROM json_each(?)) GROUP BY runId`,
      [JSON.stringify(entities.map(({ id }) => id))],
    );
    const byRun = new Map(
      counts.map(({ runId, ...stepCounts }) => [runId, stepCounts]),
    );
    return entities.map((run) => ({
      run,
      ...(byRun.get(run.id) ?? {
        stepCount: 0,
        completedSteps: 0,
        failedSteps: 0,
      }),
    }));
  }

  async latestForAutomations(ownerUserId: string, id?: string) {
    const runs = await this.latestFor(
      'automations',
      'automationId',
      ownerUserId,
      id,
    );
    return new Map(runs.map((run) => [run.automationId, run]));
  }

  async latestForTriggers(ownerUserId: string, id?: string) {
    const runs = await this.latestFor(
      'automation_triggers',
      'automationTriggerId',
      ownerUserId,
      id,
    );
    return new Map(runs.map((run) => [run.automationTriggerId, run]));
  }

  private latestFor(
    table: 'automations' | 'automation_triggers',
    foreignKey: 'automationId' | 'automationTriggerId',
    ownerUserId: string,
    id?: string,
  ) {
    // SQLite assigns a rowid on insertion, which breaks ties for existing second-precision timestamps.
    return this.runs
      .createQueryBuilder('run')
      .select([
        'run.id',
        'run.automationId',
        'run.automationTriggerId',
        'run.status',
        'run.error',
        'run.createdAt',
        'run.startedAt',
        'run.completedAt',
      ])
      .where(
        `run.id IN (
          SELECT (${latestAutomationRunId(foreignKey)})
          FROM ${table} resource
          WHERE resource.ownerUserId = :ownerUserId ${id === undefined ? '' : 'AND resource.id = :id'}
        )`,
        { ownerUserId, id },
      )
      .getMany();
  }

  /** The active runs of one account, or of every account, newest first. */
  async listActive(ownerUserId?: string) {
    const query = this.runsWithWorkflow()
      .select([
        'run.id',
        'run.ownerUserId',
        'run.automationId',
        'run.apiTokenId',
        'run.targetDeviceId',
        'run.targetHostId',
        'run.targetKind',
        'run.targetAttachmentId',
        'run.status',
        'run.createdAt',
      ])
      .addSelect('workflow.name', 'workflowName')
      .where(activeRun)
      .orderBy('run.createdAt', 'DESC');
    if (ownerUserId !== undefined)
      query.andWhere('run.ownerUserId = :ownerUserId', { ownerUserId });
    const { entities, raw } = await query.getRawAndEntities<{
      workflowName: string | null;
    }>();
    return entities.map((run, index) => ({
      run,
      workflowName: raw[index]?.workflowName ?? null,
    }));
  }

  async listApplicationWorkflows(
    ownerUserId: string,
    target: MachineColumns,
    page: number,
    pageSize: number,
    search: string,
    automationId?: string,
  ) {
    const query = this.applicationWorkflows(ownerUserId, target);
    if (automationId) {
      query.andWhere('run.automationId = :automationId', { automationId });
    }
    if (search) {
      query.andWhere(
        '(instr(lower(workflow.name), lower(:search)) > 0 OR instr(lower(run.id), lower(:search)) > 0)',
        { search },
      );
    }
    const [total, result] = await Promise.all([
      query.getCount(),
      query
        .clone()
        .select([
          'run.id',
          'run.automationId',
          'run.status',
          'run.trigger',
          'run.draft',
          'run.createdAt',
          'run.startedAt',
          'run.completedAt',
        ])
        .addSelect('workflow.name', 'automationName')
        .orderBy('run.createdAt', 'DESC')
        .addOrderBy('run.rowid', 'DESC')
        .limit(pageSize)
        .offset(page * pageSize)
        .getRawAndEntities<{ automationName: string | null }>(),
    ]);
    return {
      items: result.entities.map((run, index) => ({
        run,
        automationName: result.raw[index]?.automationName ?? null,
      })),
      total,
    };
  }

  async findApplicationWorkflow(
    ownerUserId: string,
    target: MachineColumns,
    runId: string,
  ) {
    const {
      entities: [run],
      raw,
    } = await this.applicationWorkflows(ownerUserId, target)
      .andWhere('run.id = :runId', { runId })
      .addSelect('run.stepResultsJson')
      .addSelect('workflow.name', 'automationName')
      .getRawAndEntities<{ automationName: string | null }>();
    return run ? { run, automationName: raw[0]?.automationName ?? null } : null;
  }

  private applicationWorkflows(ownerUserId: string, target: MachineColumns) {
    return this.runsWithWorkflow()
      .where({
        ownerUserId,
        targetDeviceId: target.targetDeviceId,
        targetHostId: target.targetHostId,
      })
      .andWhere(`${adHocRunKind} = 0`);
  }

  private runsWithWorkflow() {
    return this.runs
      .createQueryBuilder('run')
      .leftJoin(
        Automation,
        'workflow',
        'workflow.id = run.automationId AND workflow.ownerUserId = run.ownerUserId',
      );
  }

  listAdHocAiForTarget(
    ownerUserId: string,
    targetDeviceId: string,
    limit = 20,
    attachmentId?: string,
  ) {
    return this.adHocRuns(ownerUserId, targetDeviceId, attachmentId)
      .addSelect('run.stepResultsJson')
      .take(Math.max(1, Math.min(Math.trunc(limit), 50)))
      .getMany();
  }

  listAllAdHocAiForTarget(
    ownerUserId: string,
    targetDeviceId: string,
    attachmentId?: string,
  ) {
    return this.adHocRuns(ownerUserId, targetDeviceId, attachmentId)
      .select(['run.id', 'run.status'])
      .getMany();
  }

  private adHocRuns(
    ownerUserId: string,
    targetDeviceId: string,
    attachmentId?: string,
  ) {
    return (
      this.runs
        .createQueryBuilder('run')
        .where({
          ownerUserId,
          targetDeviceId,
          targetHostId: deviceHostId,
          ...(attachmentId && { targetAttachmentId: attachmentId }),
        })
        .andWhere(`${adHocRunKind} = 1`)
        // Single-step trials share the ad hoc key but are not part of the device agent's conversation.
        .andWhere(`run.automationId LIKE '${adHocAiPattern}'`)
        .orderBy('run.createdAt', 'DESC')
        .addOrderBy('run.rowid', 'DESC')
    );
  }

  findByOwnerAndId(ownerUserId: string, id: string) {
    return this.runs
      .createQueryBuilder('run')
      .addSelect('run.stepResultsJson')
      .where({ ownerUserId, id })
      .getOne();
  }

  findMetadataByOwnerAndId(ownerUserId: string, id: string) {
    return this.runs.findOneBy({ ownerUserId, id });
  }

  existsForOwner(ownerUserId: string, id: string) {
    return this.runs.existsBy({ ownerUserId, id });
  }

  async deleteByIds(ownerUserId: string, ids: string[]) {
    if (!ids.length) return 0;
    return this.queue.run(() =>
      this.runs.manager.transaction(async (manager) => {
        let removed = 0;
        for (let i = 0; i < ids.length; i += historyBatchSize) {
          removed += await deleteHistoryBatch(
            manager,
            ids.slice(i, i + historyBatchSize),
            ownerUserId,
          );
        }
        return removed;
      }),
    );
  }

  async pruneWorkflowHistory(cutoff: Date) {
    let removedRuns = 0;
    while (true) {
      const count = await this.queue.run(() =>
        this.runs.manager.transaction(async (manager) => {
          const expired = await manager
            .createQueryBuilder(AutomationRun, 'run')
            .select('run.id', 'id')
            .where(finishedRun)
            .andWhere(`${finishTime} < :cutoff`, { cutoff })
            .orderBy(finishTime, 'ASC')
            .limit(historyBatchSize)
            .getRawMany<{ id: string }>();
          if (!expired.length) return 0;
          return deleteHistoryBatch(
            manager,
            expired.map(({ id }) => id),
          );
        }),
      );
      removedRuns += count;
      if (count < historyBatchSize) return { removedRuns };
    }
  }
}
