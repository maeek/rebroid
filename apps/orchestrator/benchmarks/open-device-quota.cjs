// Build the orchestrator and run this file against each revision.
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { performance } = require('node:perf_hooks');
const {
  AndroidApplication,
} = require('../dist/src/android-apps/android-application.entity');
const {
  AndroidAppLifecycleJob,
} = require('../dist/src/android-apps/lifecycle/entities/android-app-lifecycle-job.entity');
const {
  AndroidAppsLifecycleTransitionService,
} = require('../dist/src/android-apps/common/services/android-apps-lifecycle-transition.service');
const {
  assertOpenDeviceSlot,
} = require('../dist/src/android-apps/common/services/open-device-quota');
const {
  InitializeSqliteSchema1800000009000,
} = require('../dist/src/database/migrations/1800000009000-initialize-sqlite-schema');
const {
  SerializedSqliteDataSource,
} = require('../dist/src/database/serialized-sqlite-data-source');

async function medianMs(run, cleanup) {
  const samples = [];
  for (let i = 0; i < 36; i++) {
    const start = performance.now();
    const result = await run();
    const elapsed = performance.now() - start;
    if (i >= 5) samples.push(elapsed);
    if (cleanup) await cleanup(result);
  }
  return samples.sort((a, b) => a - b)[15];
}

async function benchmark(directory, stopped) {
  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: join(directory, String(stopped)),
    entities: [AndroidApplication, AndroidAppLifecycleJob],
    migrations: [InitializeSqliteSchema1800000009000],
    migrationsRun: true,
    prepareDatabase(connection) {
      connection.pragma('journal_mode = WAL');
      connection.pragma('synchronous = NORMAL');
    },
  }).initialize();
  try {
    const native = db.driver.databaseConnection;
    const insert = native.prepare(`INSERT INTO android_devices
      (id, name, ownerUserId, status, lifecycleStage, containerImage, containerName, networkName, volumeName)
      VALUES (?, 'fixture', ?, ?, ?, 'image', 'container', 'network', 'volume')`);
    native.transaction(() => {
      for (let i = 0; i < stopped; i++) {
        insert.run('device-' + i, 'owner', 'stopped', 'stopped');
        insert.run('other-' + i, 'other', 'stopped', 'stopped');
      }
      insert.run('running', 'owner', 'running', 'ready');
      insert.run('starting', 'owner', 'provisioning', 'queued');
      insert.run('stopping', 'owner', 'running', 'stopping');
      native.exec(`INSERT INTO external_android_devices
        (id, ownerUserId, name, transport, selector, attemptId, connection)
        VALUES ('external', 'owner', 'external', 'usb', 'selector', 'attempt', '{}')`);
    })();

    const guard = (limit) =>
      db.transaction((manager) =>
        assertOpenDeviceSlot(manager, 'owner', limit),
      );
    await assert.rejects(guard(4), /Open device limit reached \(4\/4\)/);
    const guardMs = await medianMs(() => guard(5));
    const transitions = new AndroidAppsLifecycleTransitionService(
      db,
      null,
      { isEnabled: () => true },
      null,
    );
    const apps = db.getRepository(AndroidApplication);
    const jobs = db.getRepository(AndroidAppLifecycleJob);
    const reserveMs = await medianMs(
      () =>
        transitions.createProvisionJob(
          apps.create({
            name: 'new',
            ownerUserId: 'owner',
            containerImage: 'image',
            containerName: 'new',
            networkName: 'new',
            volumeName: 'new',
          }),
          5,
        ),
      async (job) => {
        assert.equal(job.kind, 'provision');
        await jobs.delete(job.id);
        await apps.delete(job.applicationId);
      },
    );
    console.log(
      JSON.stringify({ stoppedPerOwner: stopped, guardMs, reserveMs }),
    );
  } finally {
    await db.destroy();
  }
}

async function main() {
  const directory = await mkdtemp(join(tmpdir(), 'rebroid-quota-'));
  try {
    for (const stopped of [50, 1000, 10000, 50000])
      await benchmark(directory, stopped);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
