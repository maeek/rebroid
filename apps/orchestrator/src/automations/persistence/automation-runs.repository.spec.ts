import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { storedDefinitionJson } from '../testing/stored-definition-json';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { SerialQueue } from '../../common/serial-queue';
import { Automation } from '../entities/automation.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import {
  AutomationTrigger,
  AutomationTriggerType,
} from '../entities/automation-trigger.entity';
import {
  AutomationRun,
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { adHocAiAutomationIdPrefix } from '../contracts/automation-run-kind';
import { AutomationRunsRepository } from './automation-runs.repository';
import { openTestDatabase } from '../../database/testing/open-test-database';

let db: SerializedSqliteDataSource;
let runs: AutomationRunsRepository;

beforeEach(async () => {
  db = await openTestDatabase([
    Automation,
    AutomationRun,
    AutomationRunEvent,
    AutomationTrigger,
  ]);
  runs = new AutomationRunsRepository(
    db.getRepository(AutomationRun),
    new SerialQueue(),
  );
});

afterEach(async () => {
  await db.destroy();
});

const second = (offset: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, offset));

const saveRun = (run: Partial<AutomationRun> = {}) =>
  db.getRepository(AutomationRun).save({
    ownerUserId: 'owner',
    automationId: 'workflow',
    automationTriggerId: null,
    targetDeviceId: 'phone',
    targetProfileMode: null,
    targetProfileName: null,
    trigger: AutomationRunTrigger.Manual,
    status: AutomationRunStatus.Success,
    startedAt: null,
    completedAt: null,
    error: null,
    createdAt: second(0),
    ...run,
  });

const saveWorkflow = (id: string, ownerUserId = 'owner', name = id) =>
  db.getRepository(Automation).save({
    id,
    ownerUserId,
    name,
    description: null,
    definitionJson: storedDefinitionJson(),
  });

const saveStepResult = (runId: string, sequence: number, status: string) =>
  db.query(
    'INSERT INTO automation_run_step_results(runId,sequence,resultJson) VALUES(?,?,?)',
    [runId, sequence, JSON.stringify({ stepId: `step-${sequence}`, status })],
  );

describe('AutomationRunsRepository', () => {
  it('lists the runs of one machine by its host, and of a device without one', async () => {
    const onHost = (targetHostId: string) =>
      saveRun({
        targetKind: 'virtual-machine',
        targetHostId,
        targetDeviceId: 'same-id',
      });
    const onA = await onHost('a');
    await onHost('b');
    const device = await saveRun({ targetDeviceId: 'same-id' });

    const listed = async (targetHostId?: string) =>
      (
        await runs.searchHistory('workflow', {
          ownerUserId: 'owner',
          targetDeviceId: 'same-id',
          targetHostId,
        })
      ).items.map(({ run }) => run.id);

    expect(await listed('a')).toEqual([onA.id]);
    expect(await listed()).toEqual([device.id]);
  });

  it('returns the latest run per owned workflow, breaking timestamp ties by insertion order', async () => {
    await saveWorkflow('first');
    await saveWorkflow('second');
    await saveWorkflow('foreign', 'other');
    await saveRun({ automationId: 'first', createdAt: second(1) });
    const tied = await saveRun({
      automationId: 'first',
      createdAt: second(1),
      status: AutomationRunStatus.Failed,
    });
    const onlySecond = await saveRun({
      automationId: 'second',
      createdAt: second(0),
    });
    await saveRun({
      ownerUserId: 'other',
      automationId: 'foreign',
      createdAt: second(5),
    });

    const latest = await runs.latestForAutomations('owner');

    expect([...latest.keys()].sort()).toEqual(['first', 'second']);
    expect(latest.get('first')).toMatchObject({
      id: tied.id,
      status: AutomationRunStatus.Failed,
    });
    expect(latest.get('second')?.id).toBe(onlySecond.id);
    const single = await runs.latestForAutomations('owner', 'second');
    expect([...single.keys()]).toEqual(['second']);
  });

  it('returns the latest run per owned trigger', async () => {
    await saveWorkflow('workflow');
    await db.getRepository(AutomationTrigger).save({
      id: 'nightly',
      ownerUserId: 'owner',
      name: 'Nightly',
      description: null,
      automationId: 'workflow',
      targetDeviceId: 'phone',
      profileMode: null,
      profileName: null,
      triggerType: AutomationTriggerType.Schedule,
      triggerConfigJson: '{}',
      nextRunAt: null,
      lastEnqueueFailureAt: null,
      lastEnqueueError: null,
    });
    await saveRun({ automationTriggerId: 'nightly', createdAt: second(1) });
    const latest = await saveRun({
      automationTriggerId: 'nightly',
      createdAt: second(2),
    });
    await saveRun({ automationTriggerId: null, createdAt: second(3) });

    const result = await runs.latestForTriggers('owner');

    expect([...result.keys()]).toEqual(['nightly']);
    expect(result.get('nightly')?.id).toBe(latest.id);
  });

  it('lists active runs with their workflow name, newest first', async () => {
    await saveWorkflow('workflow', 'owner', 'Release');
    const queued = await saveRun({
      status: AutomationRunStatus.Queued,
      createdAt: second(1),
    });
    const running = await saveRun({
      automationId: `${adHocAiAutomationIdPrefix}chat`,
      status: AutomationRunStatus.Running,
      createdAt: second(2),
      targetDeviceId: 'tablet',
    });
    await saveRun({
      status: AutomationRunStatus.Success,
      createdAt: second(3),
    });
    const foreign = await saveRun({
      ownerUserId: 'other',
      status: AutomationRunStatus.Running,
      targetDeviceId: 'watch',
      createdAt: second(4),
    });

    const active = await runs.listActive('owner');

    expect(
      active.map(({ run, workflowName }) => [run.id, workflowName]),
    ).toEqual([
      [running.id, null],
      [queued.id, 'Release'],
    ]);
    expect((await runs.listActive()).map(({ run }) => run.id)).toEqual([
      foreign.id,
      running.id,
      queued.id,
    ]);
    expect((await runs.listAllActive()).map(({ id }) => id)).toEqual([
      queued.id,
      running.id,
      foreign.id,
    ]);
  });

  it('lists workflow runs newest first with ordered step results and a bounded limit', async () => {
    const older = await saveRun({ createdAt: second(1) });
    const newer = await saveRun({ createdAt: second(2) });
    await saveRun({ automationId: 'another', createdAt: second(3) });
    await saveStepResult(newer.id, 2, 'failed');
    await saveStepResult(newer.id, 1, 'success');

    const listed = await runs.listHistoryForAutomation('owner', 'workflow');

    expect(listed.map(({ run }) => run.id)).toEqual([newer.id, older.id]);
    expect(
      await runs.listHistoryForAutomation('owner', 'workflow', 0),
    ).toHaveLength(1);
    const detail = await runs.findByOwnerAndId('owner', newer.id);
    expect(
      JSON.parse(detail!.stepResultsJson!).map(
        ({ status }: { status: string }) => status,
      ),
    ).toEqual(['success', 'failed']);
    const withoutSteps = await runs.findByOwnerAndId('owner', older.id);
    expect(withoutSteps!.stepResultsJson).toBe('[]');
    expect(await runs.findByOwnerAndId('other', newer.id)).toBeNull();
  });

  it('sorts the run history by when a run started or by its steps, with the step counts of each run', async () => {
    const queued = await saveRun({ createdAt: second(3) });
    const late = await saveRun({ createdAt: second(1), startedAt: second(4) });
    const early = await saveRun({ createdAt: second(2) });
    await saveRun({ automationId: 'ephemeral-step-trial' });
    await saveStepResult(early.id, 1, 'success');
    await saveStepResult(early.id, 2, 'failed');
    await saveStepResult(queued.id, 1, 'skipped');

    const listed = async (sort?: string) =>
      (
        await runs.searchHistory(undefined, { ownerUserId: 'owner', sort })
      ).items.map(({ run, ...counts }) => [run.id, ...Object.values(counts)]);

    const rows = {
      late: [late.id, 0, 0, 0],
      queued: [queued.id, 1, 0, 0],
      early: [early.id, 2, 1, 1],
    };
    expect(await listed()).toEqual([rows.late, rows.queued, rows.early]);
    expect(await listed('steps:desc')).toEqual([
      rows.early,
      rows.queued,
      rows.late,
    ]);
  });

  /** How SQLite finds the rows of the sorted query that a read makes. */
  const planOf = async (read: () => Promise<unknown>) => {
    const connection = (
      db.driver as unknown as {
        databaseConnection: { prepare: (sql: string) => unknown };
      }
    ).databaseConnection;
    const prepare = vi.spyOn(connection, 'prepare');
    await read();
    const sorted = prepare.mock.calls
      .map(([sql]) => sql)
      .find((sql) => sql.includes('ORDER BY'));
    prepare.mockRestore();

    const plan = await db.query<{ detail: string }[]>(
      `EXPLAIN QUERY PLAN ${sorted!.replaceAll('?', "''")}`,
    );
    return plan.map(({ detail }) => detail);
  };

  it('reads the newest runs from their index instead of sorting the whole history', async () => {
    await saveRun();
    expect(
      await planOf(() =>
        runs.searchHistory(undefined, { ownerUserId: 'owner' }),
      ),
    ).toEqual([
      expect.stringContaining('automation_runs_owner_kind_started_idx'),
    ]);
  });

  it('finds the active runs of every account in their index, not in the whole history', async () => {
    await saveRun();
    for (const read of [() => runs.listActive(), () => runs.listAllActive()])
      expect((await planOf(read))[0]).toContain(
        'automation_runs_active_target_unique',
      );
  });

  it('lists ad hoc AI runs for one target and optionally one attachment', async () => {
    const adHoc = `${adHocAiAutomationIdPrefix}chat`;
    const first = await saveRun({
      automationId: adHoc,
      targetAttachmentId: 'old',
      createdAt: second(1),
    });
    const current = await saveRun({
      automationId: adHoc,
      targetAttachmentId: 'current',
      createdAt: second(2),
    });
    await saveRun({ automationId: 'workflow', createdAt: second(3) });
    await saveRun({
      automationId: adHoc,
      targetDeviceId: 'tablet',
      createdAt: second(4),
    });

    expect(
      (await runs.listAdHocAiForTarget('owner', 'phone')).map(({ id }) => id),
    ).toEqual([current.id, first.id]);
    expect(
      (await runs.listAdHocAiForTarget('owner', 'phone', 1)).map(
        ({ id }) => id,
      ),
    ).toEqual([current.id]);
    expect(
      await runs.listAllAdHocAiForTarget('owner', 'phone', 'current'),
    ).toEqual([
      expect.objectContaining({
        id: current.id,
        status: AutomationRunStatus.Success,
      }),
    ]);
  });

  it('finds shortcut invocations and checks ownership', async () => {
    const run = await saveRun({ invocationKey: 'shortcut-1' });

    expect((await runs.findShortcutInvocation('owner', 'shortcut-1'))?.id).toBe(
      run.id,
    );
    expect(await runs.findShortcutInvocation('other', 'shortcut-1')).toBeNull();
    expect(await runs.existsForOwner('owner', run.id)).toBe(true);
    expect(await runs.existsForOwner('other', run.id)).toBe(false);
    expect((await runs.findMetadataByOwnerAndId('owner', run.id))?.id).toBe(
      run.id,
    );
  });

  it('deletes only the owner’s runs together with their events and step results', async () => {
    const owned = await saveRun();
    const foreign = await saveRun({ ownerUserId: 'other' });
    await saveStepResult(owned.id, 1, 'success');
    await db.getRepository(AutomationRunEvent).save({
      runId: owned.id,
      ownerUserId: 'owner',
      sequence: 1,
      type: 'run.queued',
      message: 'Automation queued.',
    });

    expect(await runs.deleteByIds('owner', [])).toBe(0);
    expect(await runs.deleteByIds('owner', [owned.id, foreign.id])).toBe(1);

    expect(await runs.findById(owned.id)).toBeNull();
    expect(await runs.findById(foreign.id)).not.toBeNull();
    expect(await db.getRepository(AutomationRunEvent).count()).toBe(0);
    expect(
      await db.query(
        'SELECT count(*) AS count FROM automation_run_step_results',
      ),
    ).toEqual([{ count: 0 }]);
  });
});
