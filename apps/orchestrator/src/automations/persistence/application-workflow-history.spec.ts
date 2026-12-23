import { storedDefinitionJson } from '../testing/stored-definition-json';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { SerialQueue } from '../../common/serial-queue';
import { orchestratorMigrations } from '../../database/migrations';
import { Automation } from '../entities/automation.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import {
  AutomationRun,
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { AutomationRunsRepository } from './automation-runs.repository';
import { decodeRunHistoryCursor } from './run-history-cursor';

const app = { targetHostId: '', targetDeviceId: 'app' };

let db: SerializedSqliteDataSource;
let runs: AutomationRunsRepository;

beforeEach(async () => {
  db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [Automation, AutomationRun, AutomationRunEvent],
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  runs = new AutomationRunsRepository(
    db.getRepository(AutomationRun),
    new SerialQueue(),
  );
});

afterEach(async () => {
  await db.destroy();
});

it('seeks to the requested history without sorting unrelated runs', async () => {
  const log = jest.spyOn(db.logger, 'logQuery');
  await runs.pruneWorkflowHistory(new Date());
  await runs.listAdHocAiForTarget('owner', 'phone');
  await runs.listAdHocAiForTarget('owner', 'phone', 20, 'current');
  const reads = log.mock.calls.filter(([sql]) => sql.startsWith('SELECT'));
  log.mockRestore();
  const indexes = [
    'automation_runs_retention_idx',
    'automation_runs_owner_target_kind_created_idx',
    'automation_runs_attachment_history_idx',
  ];
  expect(reads).toHaveLength(indexes.length);
  for (const [index, [sql, parameters]] of reads.entries()) {
    const plan: { detail: string }[] = await db.query(
      'EXPLAIN QUERY PLAN ' + sql,
      parameters,
    );
    const steps = plan.map((row) => row.detail).join('\n');
    expect(steps).toContain('SEARCH run USING INDEX ' + indexes[index]);
    expect(steps).toContain('<expr>');
    expect(steps).not.toContain('TEMP B-TREE');
  }
});

it('searches and pages retained workflow history beyond the first fifty runs', async () => {
  const repository = db.getRepository(AutomationRun);
  const old = {
    automationId: 'workflow',
    ownerUserId: 'owner',
    targetDeviceId: 'old-device',
    trigger: AutomationRunTrigger.Manual,
    status: AutomationRunStatus.Failed,
    error: 'Ancien échec',
    createdAt: new Date('2025-01-01'),
  };
  const failed = await repository.save({ ...old });
  await repository.insert([
    { ...old, ownerUserId: 'another-owner' },
    { ...old, automationId: 'another-workflow' },
    ...Array.from({ length: 60 }, () => ({
      ...old,
      targetDeviceId: 'other',
      status: AutomationRunStatus.Success,
      error: null,
      createdAt: new Date('2026-01-01'),
    })),
  ]);
  const scope = { ownerUserId: 'owner' };
  const search = await runs.searchHistory('workflow', {
    ...scope,
    q: 'ANCIEN ÉCHEC',
    status: AutomationRunStatus.Failed,
  });
  expect(search).toMatchObject({
    total: 1,
    items: [{ run: { id: failed.id } }],
  });
  const targets = await runs.searchHistory('workflow', {
    ...scope,
    q: 'My phone',
    matchingTargetIds: ['old-device'],
    sort: 'steps:desc',
  });
  expect(targets.items.map(({ run }) => run.id)).toEqual([failed.id]);
  const uuid = '7d1c0c5e-0000-4000-8000-000000000001';
  const onMachine = { ...old, targetDeviceId: uuid, createdAt: new Date() };
  const [here, elsewhere] = await repository.save([
    { ...onMachine, targetKind: 'virtual-machine', targetHostId: 'lab' },
    { ...onMachine, targetKind: 'virtual-machine', targetHostId: 'attic' },
  ]);
  const machines = await runs.searchHistory('workflow', {
    ...scope,
    q: 'Build server',
    matchingTargetIds: ['old-device', uuid],
    matchingVirtualMachines: [{ hostId: 'lab', uuid }],
  });
  expect(machines.items.map(({ run }) => run.id).sort()).toEqual(
    [failed.id, here.id].sort(),
  );
  await repository.delete([here.id, elsewhere.id]);
  const page = await runs.searchHistory('workflow', {
    ...scope,
    page: 2,
    pageSize: 50,
  });
  expect(page.total).toBe(61);
  expect(page.items).toHaveLength(11);
  expect(page.items.at(-1)?.run.id).toBe(failed.id);
});

it('continues from a cursor without repeating rows when new runs start between pages', async () => {
  const repository = db.getRepository(AutomationRun);
  const run = (index: number) => ({
    automationId: 'workflow',
    ownerUserId: 'owner',
    targetDeviceId: 'device',
    trigger: AutomationRunTrigger.Manual,
    status: AutomationRunStatus.Success,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
  });
  await repository.insert(Array.from({ length: 25 }, (_, index) => run(index)));
  const scope = { ownerUserId: 'owner', pageSize: 10 };

  const seen: string[] = [];
  let page = await runs.searchHistory('workflow', scope);
  expect(page).toMatchObject({ total: 25, page: 1 });
  seen.push(...page.items.map(({ run: item }) => item.id));
  let newer = 100;
  while (page.nextCursor) {
    // Newer runs sort first, so plain offsets would repeat rows on the next page.
    await repository.insert([run(newer++), run(newer++)]);
    const cursor = decodeRunHistoryCursor(page.nextCursor);
    page = await runs.searchHistory('workflow', scope, cursor);
    expect(page.total).toBe(25);
    seen.push(...page.items.map(({ run: item }) => item.id));
  }

  expect(seen).toHaveLength(25);
  expect(new Set(seen).size).toBe(25);
  expect(page.page).toBe(3);
  const fresh = await runs.searchHistory('workflow', scope);
  expect(fresh.total).toBe(25 + (newer - 100));
});

it('pages persisted workflow runs by owner and app, retaining deleted workflow runs and excluding ad hoc AI and step trials', async () => {
  await db.getRepository(Automation).insert({
    id: 'workflow',
    ownerUserId: 'owner',
    name: 'Check inventory',
    definitionJson: storedDefinitionJson(),
  });
  const save = (values: Partial<AutomationRun> = {}) =>
    db.getRepository(AutomationRun).save({
      ownerUserId: 'owner',
      targetDeviceId: 'app',
      automationId: 'workflow',
      trigger: AutomationRunTrigger.Manual,
      status: AutomationRunStatus.Success,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      ...values,
    });
  const completed = await save();
  const failed = await save({
    status: AutomationRunStatus.Failed,
    automationId: 'deleted',
    error: 'Runtime unavailable',
  });
  const otherApp = await save({ targetDeviceId: 'other-app' });
  const otherOwner = await save({ ownerUserId: 'other-owner' });
  const adHoc = await save({ automationId: 'ephemeral-ai-fixture' });
  const stepTrial = await save({ automationId: 'ephemeral-step-fixture' });
  const allRuns = await runs.searchHistory(undefined, { ownerUserId: 'owner' });
  expect(allRuns.items.map(({ run }) => run.id).sort()).toEqual(
    [completed.id, failed.id, otherApp.id].sort(),
  );
  for (const [index, status] of ['success', 'failed', 'skipped'].entries()) {
    await db.query(
      'INSERT INTO automation_run_step_results (runId, sequence, resultJson) VALUES (?, ?, ?)',
      [completed.id, index + 1, JSON.stringify({ status })],
    );
  }

  const first = await runs.listApplicationWorkflows('owner', app, 0, 1, '');
  expect(first).toMatchObject({
    total: 2,
    items: [{ run: { id: failed.id }, automationName: null }],
  });
  const second = await runs.listApplicationWorkflows('owner', app, 1, 1, '');
  expect(second).toMatchObject({
    total: 2,
    items: [
      {
        run: { id: completed.id, status: AutomationRunStatus.Success },
        automationName: 'Check inventory',
      },
    ],
  });
  expect(second.items[0]?.run.stepResultsJson).toBeUndefined();
  const history = await runs.listHistoryForAutomation('owner', 'workflow');
  expect(history.map(({ run }) => run.id)).toEqual([otherApp.id, completed.id]);
  expect(history[0]).toMatchObject({
    stepCount: 0,
    completedSteps: 0,
    failedSteps: 0,
  });
  expect(history[1]).toMatchObject({
    stepCount: 3,
    completedSteps: 1,
    failedSteps: 1,
  });
  expect(history[1]?.run).not.toHaveProperty(
    'stepResultsJson',
    expect.anything(),
  );
  await expect(
    runs.listApplicationWorkflows('owner', app, 0, 25, 'INVENTORY'),
  ).resolves.toMatchObject({ total: 1 });
  await expect(
    runs.listApplicationWorkflows('owner', app, 0, 25, '%'),
  ).resolves.toMatchObject({ total: 0 });
  await expect(
    runs.listApplicationWorkflows('owner', app, 0, 25, '', 'workflow'),
  ).resolves.toMatchObject({
    total: 1,
    items: [{ run: { id: completed.id } }],
  });
  await expect(
    runs.findApplicationWorkflow('owner', app, failed.id),
  ).resolves.toMatchObject({
    run: { error: 'Runtime unavailable' },
  });
  for (const excluded of [otherApp, otherOwner, adHoc, stepTrial]) {
    await expect(
      runs.findApplicationWorkflow('owner', app, excluded.id),
    ).resolves.toBeNull();
  }
});

it('keeps the runs of one UUID on two hosts apart', async () => {
  const save = (targetHostId: string) =>
    db.getRepository(AutomationRun).save({
      automationId: 'workflow',
      ownerUserId: 'owner',
      targetKind: 'virtual-machine',
      targetHostId,
      targetDeviceId: 'uuid',
      trigger: AutomationRunTrigger.Manual,
      status: AutomationRunStatus.Success,
    });
  const here = await save('host-a');
  const there = await save('host-b');
  const machine = { targetHostId: 'host-a', targetDeviceId: 'uuid' };

  await expect(
    runs.listApplicationWorkflows('owner', machine, 0, 25, ''),
  ).resolves.toMatchObject({ total: 1, items: [{ run: { id: here.id } }] });
  await expect(
    runs.findApplicationWorkflow('owner', machine, here.id),
  ).resolves.toMatchObject({ run: { id: here.id } });
  await expect(
    runs.findApplicationWorkflow('owner', machine, there.id),
  ).resolves.toBeNull();
});

it('prunes only expired finished workflow and ad hoc AI runs with their results and events', async () => {
  const events = db.getRepository(AutomationRunEvent);
  const cutoff = new Date('2026-11-01T12:00:00Z');
  const old = new Date('2026-10-01T00:00:00Z');
  const save = async (id: string, values: Partial<AutomationRun> = {}) => {
    await db.getRepository(AutomationRun).save({
      id,
      ownerUserId: 'owner',
      targetDeviceId: id,
      automationId: 'deleted-workflow',
      trigger: AutomationRunTrigger.Manual,
      status: AutomationRunStatus.Success,
      completedAt: old,
      createdAt: old,
      ...values,
    });
    await events.insert({
      runId: id,
      ownerUserId: 'owner',
      sequence: 1,
      type: 'vision.ocr.exchange',
      message: 'OCR returned text.',
      dataJson: '{}',
    });
    await db.query(
      'INSERT INTO automation_run_step_results (runId, sequence, resultJson) VALUES (?, 1, ?)',
      [id, '{}'],
    );
  };
  await save('old-success');
  await save('old-failure', {
    ownerUserId: 'other-owner',
    status: AutomationRunStatus.Failed,
  });
  await save('old-canceled', { status: AutomationRunStatus.Canceled });
  await save('active', { status: AutomationRunStatus.Running });
  await save('queued', { status: AutomationRunStatus.Queued });
  await save('cutoff', { completedAt: cutoff });
  await save('recent', { completedAt: new Date('2026-11-02T00:00:00Z') });
  await save('ad-hoc', { automationId: 'ephemeral-ai-fixture' });
  await save('ad-hoc-active', {
    automationId: 'ephemeral-ai-active',
    status: AutomationRunStatus.Running,
  });
  await save('ad-hoc-recent', {
    automationId: 'ephemeral-ai-recent',
    completedAt: new Date('2026-11-02T00:00:00Z'),
  });
  await save('unknown-finish', { completedAt: null });
  await save('legacy-finish', { completedAt: null, updatedAt: old });

  await expect(runs.pruneWorkflowHistory(cutoff)).resolves.toEqual({
    removedRuns: 5,
  });
  const remaining = [
    'active',
    'ad-hoc-active',
    'ad-hoc-recent',
    'cutoff',
    'queued',
    'recent',
    'unknown-finish',
  ];
  expect(
    (await db.getRepository(AutomationRun).find({ order: { id: 'ASC' } })).map(
      (run) => run.id,
    ),
  ).toEqual(remaining);
  expect(
    (await events.find({ order: { runId: 'ASC' } })).map(
      (event) => event.runId,
    ),
  ).toEqual(remaining);
  const results: { runId: string }[] = await db.query(
    'SELECT runId FROM automation_run_step_results ORDER BY runId',
  );
  expect(results.map((result) => result.runId)).toEqual(remaining);
  await expect(runs.pruneWorkflowHistory(cutoff)).resolves.toEqual({
    removedRuns: 0,
  });
});

it('retains exactly the runs prescribed by status and effective finish time for every run kind', async () => {
  const cutoff = new Date('2026-11-01T00:00:00Z');
  const dates = [
    '2026-10-31 23:59:59.999',
    '2026-11-01 00:00:00',
    '2026-11-01 00:00:00.000',
    '2026-11-01 00:00:00.001',
  ];
  const survivors: string[] = [];
  let rows = 0;
  for (const status of Object.values(AutomationRunStatus)) {
    for (const automationId of [
      'workflow',
      'ephemeral-ai-run',
      'EPHEMERAL-AI-run',
    ]) {
      for (const completed of [null, ...dates]) {
        for (const updated of dates) {
          const id = String(++rows);
          await db.query(
            `INSERT INTO automation_runs
             (id, automationId, ownerUserId, targetDeviceId, trigger, status, completedAt, updatedAt)
             VALUES (?, ?, 'owner', ?, 'manual', ?, ?, ?)`,
            [id, automationId, id, status, completed, updated],
          );
          const finish = Date.parse(
            (completed ?? updated).replace(' ', 'T') + 'Z',
          );
          if (status === 'queued' || status === 'running' || finish >= +cutoff)
            survivors.push(id);
        }
      }
    }
  }
  const result = await runs.pruneWorkflowHistory(cutoff);
  expect(
    await db.query('SELECT id FROM automation_runs ORDER BY rowid'),
  ).toEqual(survivors.map((id) => ({ id })));
  expect(result.removedRuns).toBe(rows - survivors.length);
  await expect(runs.pruneWorkflowHistory(cutoff)).resolves.toEqual({
    removedRuns: 0,
  });
});

it('counts and replays repeated executions of a step for every outcome sequence up to length three', async () => {
  const table = db.getRepository(AutomationRun);
  const outcomes = ['success', 'failed', 'skipped'];
  const expected = new Map<string, string[]>();
  let sequences: string[][] = [[]];
  for (let length = 0; length <= 3; length++) {
    for (const sequence of sequences) {
      const run = await table.save({
        automationId: 'workflow',
        trigger: AutomationRunTrigger.Manual,
        ownerUserId: 'owner',
        targetDeviceId: 'app',
        status: AutomationRunStatus.Success,
      });
      expected.set(run.id, sequence);
      for (const [index, status] of sequence.entries()) {
        await db.query(
          'INSERT INTO automation_run_step_results VALUES (?, ?, ?)',
          [run.id, index + 1, JSON.stringify({ stepId: 'repeated', status })],
        );
      }
    }
    sequences = sequences.flatMap((prefix) =>
      outcomes.map((status) => [...prefix, status]),
    );
  }
  const summaries = await runs.listHistoryForAutomation(
    'owner',
    'workflow',
    100,
  );
  expect(summaries).toHaveLength(expected.size);
  for (const { run, stepCount, completedSteps, failedSteps } of summaries) {
    const sequence = expected.get(run.id)!;
    expect([stepCount, completedSteps, failedSteps]).toEqual([
      sequence.length,
      sequence.filter((status) => status === 'success').length,
      sequence.filter((status) => status === 'failed').length,
    ]);
    const detail = await runs.findByOwnerAndId('owner', run.id);
    expect(JSON.parse(detail!.stepResultsJson!)).toEqual(
      sequence.map((status) => ({ stepId: 'repeated', status })),
    );
  }
});
