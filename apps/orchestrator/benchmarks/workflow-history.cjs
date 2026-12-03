// Build the orchestrator and run the same fixture on each revision.
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const {
  AutomationRun,
} = require('../dist/src/automations/entities/automation-run.entity');
const {
  AutomationRunEvent,
} = require('../dist/src/automations/entities/automation-run-event.entity');
const {
  AutomationRunsRepository,
} = require('../dist/src/automations/persistence/automation-runs.repository');
const {
  InitializeSqliteSchema1800000008000,
} = require('../dist/src/database/migrations/1800000008000-initialize-sqlite-schema');
const {
  SerializedSqliteDataSource,
} = require('../dist/src/database/serialized-sqlite-data-source');

async function benchmark(recentRuns) {
  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [AutomationRun, AutomationRunEvent],
    migrations: [InitializeSqliteSchema1800000008000],
    migrationsRun: true,
  }).initialize();
  try {
    const native = db.driver.databaseConnection;
    const insert = native.prepare(`INSERT INTO automation_runs
      (id, automationId, ownerUserId, targetDeviceId, trigger, status, completedAt, createdAt)
      VALUES (@id, @kind, 'owner', 'device', 'manual', 'success', @date, @date)`);
    const add = (id, date) => insert.run({ id, kind: 'workflow', date });
    const insertStart = performance.now();
    native.transaction(() => {
      for (let i = 0; i < recentRuns; i++)
        add(String(i), '2026-11-02 00:00:00.000');
    })();
    console.log(
      JSON.stringify({
        recentRuns,
        insertMs: performance.now() - insertStart,
        databaseBytes:
          native.pragma('page_count', { simple: true }) *
          native.pragma('page_size', { simple: true }),
      }),
    );
    const repository = new AutomationRunsRepository(
      db.getRepository(AutomationRun),
    );
    for (const expired of [0, 1]) {
      const samples = [];
      for (let i = 0; i < 34; i++) {
        if (expired) add('old', '2026-10-01 00:00:00.000');
        const start = performance.now();
        const result = await repository.pruneWorkflowHistory(
          new Date('2026-11-01T00:00:00Z'),
        );
        const elapsed = performance.now() - start;
        assert.equal(result.removedRuns, expired);
        if (i >= 3) samples.push(elapsed);
      }
      console.log(
        JSON.stringify({
          recentRuns,
          expired,
          medianMs: samples.sort((a, b) => a - b)[15],
        }),
      );
    }
    assert.equal(
      native.prepare('SELECT COUNT(*) AS n FROM automation_runs').get().n,
      recentRuns,
    );
    insert.run({
      id: 'chat',
      kind: 'ephemeral-ai-chat',
      date: '2026-10-01 00:00:00.000',
    });
    const samples = [];
    for (let i = 0; i < 34; i++) {
      const start = performance.now();
      const history = await repository.listAdHocAiForTarget('owner', 'device');
      const elapsed = performance.now() - start;
      assert.deepEqual(
        history.map((run) => run.id),
        ['chat'],
      );
      if (i >= 3) samples.push(elapsed);
    }
    console.log(
      JSON.stringify({
        recentRuns,
        chatHistoryMedianMs: samples.sort((a, b) => a - b)[15],
      }),
    );
  } finally {
    await db.destroy();
  }
}

(async () => {
  for (const size of [100, 10000, 100000]) await benchmark(size);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
