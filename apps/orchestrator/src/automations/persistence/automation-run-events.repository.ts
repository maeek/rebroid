import type {
  AutomationRunEvent as AutomationRunEventAnswer,
  AutomationRunEventType,
} from '@rebroid/core/contracts/automation-runs';
import { containerHostOf } from '@rebroid/core/automation/stored-target';
import { isRecord } from '../../common/object-record';
import {
  assertNewApiRun,
  recordApiRun,
  type ApiRunGrant,
} from './api-run-receipt';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  In,
  QueryFailedError,
  Repository,
  type EntityManager,
} from 'typeorm';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import type { AutomationRunEventInput } from '../events/automation-run-events.types';
import {
  AutomationRun,
  AutomationRunStatus,
} from '../entities/automation-run.entity';
import {
  AUTOMATION_WRITE_QUEUE,
  type AutomationWriteQueue,
} from './automation-write-queue';
import { MetricsService } from '../../metrics/metrics.service';
import {
  WORKFLOW_TARGETS,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import type { StoredCreated } from '../management/run-management';
import type { AutomationStepResult } from '../runner/automation-runner.types';

const eventPageSize = 1_000;
const replayPageBytes = 1024 * 1024;
const conversationSummaryTypes = [
  'ai.user.message',
  'ai.message.completed',
  'run.completed',
  'run.failed',
  'run.canceled',
] as const satisfies readonly AutomationRunEventType[];

// Each literal lets SQLite seek the partial summary index, including for absent types.
const latestConversationSummaries = conversationSummaryTypes
  .map(
    (type) => `SELECT (SELECT rowid FROM automation_run_events
                       WHERE runId = requested.runId AND ownerUserId = :ownerUserId
                         AND type = '${type}'
                       ORDER BY sequence DESC LIMIT 1)
               FROM requested`,
  )
  .join(' UNION ALL ');

export class AutomationRunTargetConflictError extends Error {}
export class ShortcutInvocationConflictError extends Error {}

function isActiveTargetConflict(error: unknown) {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError: Error & { code?: string } = error.driverError;
  return (
    driverError.code === 'SQLITE_CONSTRAINT_UNIQUE' &&
    (driverError.message ===
      'UNIQUE constraint failed: automation_runs.targetHostId, automation_runs.targetDeviceId' ||
      driverError.message ===
        "UNIQUE constraint failed: index 'automation_runs_active_target_unique'")
  );
}

type RunTransition =
  | {
      status: 'running';
      shortcutRuntimeKey?: string;
      /** The attachment a run connected after it was queued while the device was offline. */
      targetAttachmentId?: string;
      targetProfileMode: string | null;
      targetProfileName: string | null;
      startedAt: Date;
      error: null;
    }
  | {
      status: 'success' | 'failed' | 'canceled';
      completedAt: Date;
      error: string | null;
    };

export type QueuedRun = Pick<
  AutomationRun,
  | 'automationId'
  | 'shortcutId'
  | 'shortcutRevision'
  | 'invocationKey'
  | 'apiTokenId'
  | 'webhookEndpointId'
  | 'webhookDeliveryId'
  | 'automationTriggerId'
  | 'parentRunId'
  | 'parentStepId'
  | 'ownerUserId'
  | 'targetDeviceId'
  | 'targetHostId'
  | 'targetKind'
  | 'targetAttachmentId'
  | 'targetProfileMode'
  | 'targetProfileName'
  | 'trigger'
  | 'draft'
> & {
  /** Chosen by who starts the run, when it has to be known before. */
  id?: string;
};

function transitionSources(status: RunTransition['status']) {
  switch (status) {
    case AutomationRunStatus.Running:
      return [AutomationRunStatus.Queued];
    case AutomationRunStatus.Success:
      return [AutomationRunStatus.Running];
    default:
      return [AutomationRunStatus.Queued, AutomationRunStatus.Running];
  }
}

/** Which machine other than a device it is, so that a reader of the events can link it. */
const targetData = ({
  targetKind,
  targetDeviceId,
  targetHostId,
  targetAttachmentId,
}: AutomationRun) => {
  if (targetKind === 'virtual-machine')
    return { targetKind, targetHostId, targetDeviceId };
  if (targetKind === 'container-workspace')
    return { targetKind, targetDeviceId };
  if (targetKind === 'container')
    return {
      targetKind,
      targetDeviceId,
      targetHostId: containerHostOf(targetHostId).hostId,
      targetContainerId: targetAttachmentId,
    };
  return {};
};

function transitionEvent(
  patch: RunTransition,
  run: AutomationRun,
  data?: Record<string, unknown>,
): Omit<AutomationRunEventInput, 'runId' | 'ownerUserId'> {
  switch (patch.status) {
    case AutomationRunStatus.Running:
      return {
        type: 'run.started',
        message: 'Automation started.',
        data: { automationId: run.automationId, ...targetData(run) },
      };
    case AutomationRunStatus.Canceled:
      return { type: 'run.canceled', message: 'Automation canceled.' };
    case AutomationRunStatus.Failed:
      return {
        type: 'run.failed',
        message: patch.error ?? 'Automation failed.',
        data,
      };
    case AutomationRunStatus.Success:
      return { type: 'run.completed', message: 'Automation completed.' };
  }
}

@Injectable()
export class AutomationRunEventsRepository {
  constructor(
    @InjectRepository(AutomationRunEvent)
    private readonly events: Repository<AutomationRunEvent>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly metrics: MetricsService,
    @Inject(WORKFLOW_TARGETS)
    private readonly targets: WorkflowTargetsPort,
    @Inject(AUTOMATION_WRITE_QUEUE)
    private readonly queue: AutomationWriteQueue,
  ) {}

  enqueueRun(
    input: QueuedRun,
    userMessage?: { prompt: string; clientMessageId?: string },
    apiGrant?: ApiRunGrant,
  ) {
    return this.persistEvent(async (manager) => {
      if (apiGrant?.deliveryKey)
        await assertNewApiRun(manager, input.ownerUserId, apiGrant);
      const result = await this.enqueueInTransaction(
        manager,
        apiGrant ? { ...input, apiTokenId: apiGrant.apiTokenId } : input,
        userMessage,
      );
      if (apiGrant?.deliveryKey)
        await recordApiRun(manager, input.ownerUserId, apiGrant, result.run.id);
      return result;
    });
  }

  async enqueueInTransaction(
    manager: EntityManager,
    input: QueuedRun,
    userMessage?: { prompt: string; clientMessageId?: string },
  ) {
    if (input.targetKind === 'external') {
      // Read the attachment under the same transaction as the device reservation.
      const attachmentId = await this.targets
        .providerOf('device')
        .readAttachment?.(manager, input.targetDeviceId, input.ownerUserId);
      if (
        input.targetAttachmentId &&
        attachmentId !== input.targetAttachmentId
      ) {
        throw new ConflictException(
          'The external attachment changed before the run could be queued.',
        );
      }
      input = { ...input, targetAttachmentId: attachmentId };
    }
    const runs = manager.getRepository(AutomationRun);
    const reservation = runs.create({
      ...input,
      status: AutomationRunStatus.Queued,
      createdAt: new Date(),
      startedAt: null,
      completedAt: null,
      error: null,
      lastEventSequence: 0,
    });
    let run: AutomationRun;
    try {
      run = await runs.save(reservation);
    } catch (error) {
      if (
        input.invocationKey &&
        error instanceof QueryFailedError &&
        error.driverError.message ===
          'UNIQUE constraint failed: automation_runs.ownerUserId, automation_runs.invocationKey'
      ) {
        throw new ShortcutInvocationConflictError(
          'This invocation was already queued.',
          { cause: error },
        );
      }
      if (isActiveTargetConflict(error)) {
        throw new AutomationRunTargetConflictError(
          'An automation run already reserves this target.',
          { cause: error },
        );
      }
      throw error;
    }
    const identity = { runId: run.id, ownerUserId: run.ownerUserId };
    const queued = await this.appendInTransaction(manager, {
      ...identity,
      type: 'run.queued',
      message: 'Automation queued.',
      data: {
        automationId: run.automationId,
        trigger: run.trigger,
        ...targetData(run),
      },
    });
    const events = [toRecord(queued)];
    if (userMessage) {
      events.push(
        toRecord(
          await this.appendInTransaction(manager, {
            ...identity,
            type: 'ai.user.message',
            message: userMessage.prompt,
            data: { clientMessageId: userMessage.clientMessageId ?? null },
          }),
        ),
      );
    }
    run.lastEventSequence = events[events.length - 1].sequence;
    return { run, events };
  }

  appendWhileRunning(input: AutomationRunEventInput) {
    return this.appendWhile(input, AutomationRunStatus.Running);
  }

  appendWhileQueued(input: AutomationRunEventInput) {
    return this.appendWhile(input, AutomationRunStatus.Queued);
  }

  private appendWhile(
    input: AutomationRunEventInput,
    status: AutomationRunStatus,
  ) {
    return this.persistEvent(async (manager) => {
      const matchesRun = await manager.getRepository(AutomationRun).existsBy({
        id: input.runId,
        ownerUserId: input.ownerUserId,
        status,
      });
      return matchesRun
        ? toRecord(await this.appendInTransaction(manager, input))
        : null;
    });
  }

  private async persistEvent<T>(
    operation: (manager: EntityManager) => Promise<T>,
  ) {
    const finishMetrics = this.metrics.beginAutomationEventPersistence();
    try {
      const event = await this.queue.run(() =>
        this.dataSource.transaction(operation),
      );
      if (event) finishMetrics('success');
      return event;
    } catch (error) {
      finishMetrics('error');
      throw error;
    }
  }

  transitionRun(
    id: string,
    patch: RunTransition,
    data?: Record<string, unknown>,
  ) {
    return this.persistEvent(async (manager) => {
      const runs = manager.getRepository(AutomationRun);
      const updated = await runs.update(
        { id, status: In(transitionSources(patch.status)) },
        patch,
      );
      if (!updated.affected) return null;
      const run = await runs.findOneByOrFail({ id });
      const record = await this.appendInTransaction(manager, {
        ...transitionEvent(patch, run, data),
        runId: id,
        ownerUserId: run.ownerUserId,
      });
      run.lastEventSequence = record.sequence;
      return { run, event: toRecord(record) };
    });
  }

  /** Stores what the run created so far, also when the run has ended meanwhile: it is there all the same. */
  recordCreated(
    id: string,
    ownerUserId: string,
    created: readonly StoredCreated[],
  ) {
    return this.queue.run(() =>
      this.dataSource
        .getRepository(AutomationRun)
        .update({ id, ownerUserId }, { createdJson: JSON.stringify(created) }),
    );
  }

  /** Binds the run to the machine as it is now, after one of its steps replaced it. */
  rebindTarget(id: string, targetAttachmentId: string) {
    return this.queue.run(() =>
      this.dataSource
        .getRepository(AutomationRun)
        .update({ id }, { targetAttachmentId }),
    );
  }

  recordStepOutcome(
    input: AutomationRunEventInput & { type: 'step.completed' | 'step.failed' },
    result: AutomationStepResult,
  ) {
    return this.persistEvent(async (manager) => {
      const updated = await manager.getRepository(AutomationRun).update(
        {
          id: input.runId,
          ownerUserId: input.ownerUserId,
          status: AutomationRunStatus.Running,
        },
        { error: result.error },
      );
      if (!updated.affected) return null;
      await manager.query(
        `INSERT INTO automation_run_step_results (runId, sequence, resultJson)
         SELECT ?, COALESCE(MAX(sequence), 0) + 1, ?
         FROM automation_run_step_results WHERE runId = ?`,
        [input.runId, JSON.stringify(result), input.runId],
      );
      return toRecord(await this.appendInTransaction(manager, input));
    });
  }

  private async appendInTransaction(
    manager: EntityManager,
    input: AutomationRunEventInput,
  ) {
    const rows = (await manager.query(
      `UPDATE automation_runs
       SET lastEventSequence = lastEventSequence + 1
       WHERE id = ?
       RETURNING lastEventSequence`,
      [input.runId],
    )) as Array<{ lastEventSequence: number }>;
    const sequence = rows[0]?.lastEventSequence;
    if (!Number.isInteger(sequence)) {
      throw new Error(
        `Cannot append an event for missing automation run "${input.runId}".`,
      );
    }
    const events = manager.getRepository(AutomationRunEvent);
    return events.save(
      events.create({
        runId: input.runId,
        ownerUserId: input.ownerUserId,
        sequence,
        type: input.type,
        stepId: input.stepId ?? null,
        parentStepId: input.parentStepId ?? null,
        message: input.message ?? '',
        dataJson: JSON.stringify(input.data ?? {}),
      }),
    );
  }

  latestSequence(ownerUserId: string, runId: string) {
    return this.queue.run(async () => {
      const event = await this.events.findOne({
        where: { ownerUserId, runId },
        order: { sequence: 'DESC' },
        select: { sequence: true },
      });
      return event?.sequence ?? 0;
    });
  }

  listReplayPage(
    ownerUserId: string,
    runId: string,
    after: number,
    through: number,
  ) {
    return this.queue.run(async () => {
      // Keep the first event even if a legacy payload exceeds a page on its own.
      const rows = await this.events
        .createQueryBuilder('event')
        .where(
          `event.id IN (
             SELECT id FROM (
               SELECT id, ROW_NUMBER() OVER (ORDER BY sequence) AS position,
                 SUM(payloadBytes) OVER (ORDER BY sequence) AS pageBytes
               FROM (
                 SELECT id, sequence, octet_length(dataJson) + octet_length(message) AS payloadBytes
                 FROM automation_run_events
                 WHERE ownerUserId = :ownerUserId AND runId = :runId
                   AND sequence > :after AND sequence <= :through
                 ORDER BY sequence LIMIT :pageSize
               )
             ) WHERE position = 1 OR pageBytes <= :pageBytes
           )`,
          {
            ownerUserId,
            runId,
            after: Number.isFinite(after) ? Math.max(0, Math.trunc(after)) : 0,
            through,
            pageSize: eventPageSize,
            pageBytes: replayPageBytes,
          },
        )
        .orderBy('event.sequence', 'ASC')
        .getMany();
      return rows.map(toRecord);
    });
  }

  async findFailureDetails(ownerUserId: string, runId: string) {
    const failure = await this.events.findOne({
      where: { ownerUserId, runId, type: 'run.failed' },
      order: { sequence: 'DESC' },
    });
    if (!failure) return {};
    const { requestId, code } = toRecord(failure).data;
    return {
      failureRequestId:
        typeof requestId === 'string' &&
        /^[a-zA-Z0-9._:-]{1,128}$/.test(requestId)
          ? requestId
          : undefined,
      failureCode:
        typeof code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(code)
          ? code
          : undefined,
    };
  }

  async listConversationEvents(ownerUserId: string, runIds: string[]) {
    if (!runIds.length) return [];
    // Seek from the end of each run and each summary type before loading payloads.
    const rows = await this.events
      .createQueryBuilder('event')
      .where(
        `event.rowid IN (
          WITH requested(runId) AS (SELECT value FROM json_each(:runIds))
          SELECT recent.rowid FROM requested CROSS JOIN automation_run_events recent
          WHERE recent.rowid IN (
            SELECT rowid FROM automation_run_events
            WHERE runId = requested.runId AND ownerUserId = :ownerUserId
            ORDER BY sequence DESC LIMIT 80
          )
          UNION ALL
          ${latestConversationSummaries}
        )`,
        { ownerUserId, runIds: JSON.stringify(runIds) },
      )
      .orderBy('event.sequence', 'ASC')
      .getMany();
    return rows.map(toRecord);
  }
}

const toRecord = (event: AutomationRunEvent): AutomationRunEventAnswer => ({
  id: event.id,
  runId: event.runId,
  ownerUserId: event.ownerUserId,
  sequence: event.sequence,
  type: event.type as AutomationRunEventType,
  stepId: event.stepId,
  parentStepId: event.parentStepId,
  message: event.message,
  data: parseData(event.dataJson),
  createdAt: event.createdAt.toISOString(),
});

const parseData = (value: string) => {
  try {
    const parsed = JSON.parse(value) as unknown;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
};
