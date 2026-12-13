import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import {
  knownOrchestratorMigrationNames,
  orchestratorMigrations,
} from '../../database/migrations';
import { prepareStagedOrchestratorDatabase } from './orchestrator-staged-preparer';

const releasesDirectory = join(__dirname, '../../../test/fixtures/releases');
const fixtureImage = 'rebroid/redroid:14.0.0-gapps';
const signal = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';
const banking = '9e7c4a10-2b8d-4d3e-8f60-1a2b3c4d5e02';
const scratch = 'c41d5e6f-7a8b-4c9d-a0e1-f2a3b4c5d603';

const releaseFixtures = async () =>
  (await readdir(releasesDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({
      label: name,
      path: join(releasesDirectory, name, 'orchestrator.sqlite'),
    }))
    .filter(({ path }) => existsSync(path));

const query = async <T = Record<string, unknown>>(
  database: string,
  sql: string,
  migrate = false,
) => {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database,
    fileMustExist: true,
    ...(migrate
      ? { migrations: orchestratorMigrations, migrationsRun: true }
      : {}),
  }).initialize();
  try {
    return (await db.query(sql)) as T[];
  } finally {
    await db.destroy();
  }
};

describe('prepareStagedOrchestratorDatabase', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-staged-orchestrator-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const stage = async (label: string) => {
    const fixture = (await releaseFixtures()).find(
      (candidate) => candidate.label === label,
    );
    if (!fixture) throw new Error(`Missing release fixture ${label}.`);
    const staged = join(directory, `${label}.sqlite`);
    await copyFile(fixture.path, staged);
    return staged;
  };

  it('migrates a v0.8.0 database and lists its devices under the current resource prefix', async () => {
    const staged = await stage('v0.8.0');

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      imageExists: () => true,
    });

    expect(summary.appliedMigrations).toEqual(
      knownOrchestratorMigrationNames().slice(1),
    );
    expect(summary.devices).toEqual([
      {
        id: banking,
        name: 'Banking',
        ownerUserId: 'fixture-owner',
        containerImage: fixtureImage,
        volumes: [
          {
            volumeName: 'restored-data-9e7c4a102b8d-default',
            profiles: ['default'],
          },
        ],
        imageMissing: false,
      },
      {
        id: scratch,
        name: 'Scratch',
        ownerUserId: 'fixture-other-owner',
        containerImage: fixtureImage,
        volumes: [],
        imageMissing: false,
      },
      {
        id: signal,
        name: 'Signal',
        ownerUserId: 'fixture-owner',
        containerImage: fixtureImage,
        volumes: [
          {
            volumeName: 'restored-data-6b3f0d2a4c1e-default',
            profiles: ['default'],
          },
          {
            volumeName: 'restored-data-6b3f0d2a4c1e-work',
            profiles: ['Work', 'work'],
          },
          {
            volumeName: 'restored-data-6b3f0d2a4c1e-travel',
            profiles: ['Travel'],
          },
        ],
        imageMissing: false,
      },
    ]);
    expect(
      await query(staged, 'SELECT name FROM migrations ORDER BY id'),
    ).toEqual(knownOrchestratorMigrationNames().map((name) => ({ name })));
  });

  it('stops every device, forgets its container and names its resources under the current prefix', async () => {
    const staged = await stage('v0.8.0');

    await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'restored',
      imageExists: () => true,
    });

    expect(
      await query(
        staged,
        `SELECT id, status, lifecycleStage, containerId, appliedRendering,
                recreateContainerOnNextStart, failure,
                containerName, networkName, volumeName
         FROM android_devices ORDER BY name`,
      ),
    ).toEqual([
      {
        id: banking,
        status: 'stopped',
        lifecycleStage: 'stopped',
        containerId: null,
        appliedRendering: null,
        recreateContainerOnNextStart: 0,
        failure: null,
        containerName: 'restored-runtime-9e7c4a102b8d',
        networkName: 'restored-net-9e7c4a102b8d',
        volumeName: 'restored-data-9e7c4a102b8d-default',
      },
      {
        id: scratch,
        status: 'stopped',
        lifecycleStage: 'stopped',
        containerId: null,
        appliedRendering: null,
        recreateContainerOnNextStart: 0,
        failure: null,
        containerName: 'restored-runtime-c41d5e6f7a8b',
        networkName: 'restored-net-c41d5e6f7a8b',
        volumeName: 'restored-data-c41d5e6f7a8b-default',
      },
      {
        id: signal,
        status: 'stopped',
        lifecycleStage: 'stopped',
        containerId: null,
        appliedRendering: null,
        recreateContainerOnNextStart: 0,
        failure: null,
        containerName: 'restored-runtime-6b3f0d2a4c1e',
        networkName: 'restored-net-6b3f0d2a4c1e',
        volumeName: 'restored-data-6b3f0d2a4c1e-default',
      },
    ]);
    expect(
      await query(staged, 'SELECT DISTINCT statusMessage FROM android_devices'),
    ).toEqual([
      {
        statusMessage:
          'Application is stopped. A new container will be created on next start.',
      },
    ]);
    expect(
      await query(staged, 'SELECT * FROM android_device_lifecycle_jobs'),
    ).toEqual([]);
  });

  it('flags devices whose runtime image is missing on this host as needing a rebuild', async () => {
    const staged = await stage('v0.8.0');
    const checked: string[] = [];

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'rebroid',
      imageExists: async (ref) => {
        checked.push(ref);
        return ref !== fixtureImage;
      },
    });

    expect(checked).toEqual([fixtureImage]);
    expect(summary.devices.map(({ imageMissing }) => imageMissing)).toEqual([
      true,
      true,
      true,
    ]);
    const rows = await query<{
      status: string;
      statusMessage: string;
      failure: string;
    }>(staged, 'SELECT status, statusMessage, failure FROM android_devices');
    for (const row of rows) {
      expect(row.status).toBe('stopped');
      expect(row.statusMessage).toBe(
        'Runtime image missing on this host. Rebuild it, then start the app.',
      );
      expect(JSON.parse(row.failure)).toEqual({
        code: 'runtime_image_missing',
        operation: 'start',
        stage: 'stopped',
        retryable: true,
        technical: `Image ${fixtureImage} is not on this host after a restore.`,
        exitCode: null,
        occurredAt: expect.any(String),
        cause: null,
      });
    }
  });

  it('marks active automation runs as interrupted and keeps run IDs and event order', async () => {
    const staged = await stage('v0.8.0');
    const eventsBefore = await query(
      staged,
      'SELECT id, runId, sequence, type FROM automation_run_events ORDER BY runId, sequence',
    );

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'rebroid',
      imageExists: () => true,
    });

    expect(summary.interruptedRuns).toBe(2);
    expect(
      await query(
        staged,
        'SELECT id, status, error, lastEventSequence, completedAt IS NOT NULL AS completed FROM automation_runs ORDER BY id',
      ),
    ).toEqual([
      {
        id: 'run-completed',
        status: 'success',
        error: null,
        lastEventSequence: 3,
        completed: 1,
      },
      {
        id: 'run-queued',
        status: 'failed',
        error: 'Automation stopped because Rebroid was restored from a backup.',
        lastEventSequence: 1,
        completed: 1,
      },
      {
        id: 'run-running',
        status: 'failed',
        error: 'Automation stopped because Rebroid was restored from a backup.',
        lastEventSequence: 3,
        completed: 1,
      },
    ]);
    const eventsAfter = await query<{
      runId: string;
      sequence: number;
      type: string;
      message: string;
    }>(
      staged,
      'SELECT id, runId, sequence, type, message FROM automation_run_events ORDER BY runId, sequence',
    );
    expect(eventsAfter).toEqual(
      expect.arrayContaining(
        eventsBefore.map((event) => expect.objectContaining(event as object)),
      ),
    );
    expect(
      eventsAfter
        .filter(({ type }) => type === 'run.failed')
        .map(({ runId, sequence, message }) => ({ runId, sequence, message })),
    ).toEqual([
      {
        runId: 'run-queued',
        sequence: 1,
        message:
          'Automation stopped because Rebroid was restored from a backup.',
      },
      {
        runId: 'run-running',
        sequence: 3,
        message:
          'Automation stopped because Rebroid was restored from a backup.',
      },
    ]);
  });

  it('marks external devices as needing to be attached again', async () => {
    const staged = await stage('v0.8.0');

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'rebroid',
      imageExists: () => true,
    });

    expect(summary.externalDevices).toEqual([
      { id: 'external-pixel-8', name: 'Pixel 8' },
    ]);
    const [device] = await query<{
      attemptId: string | null;
      connection: string;
      trustDigest: string | null;
    }>(
      staged,
      'SELECT attemptId, connection, trustDigest FROM external_android_devices',
    );
    expect(device.attemptId).toBeNull();
    expect(device.trustDigest).toBe('f'.repeat(64));
    expect(JSON.parse(device.connection)).toEqual({
      displaySize: { width: 1080, height: 2400 },
      profile: {
        manufacturer: 'Google',
        model: 'Pixel 8',
        androidRelease: '16',
        sdk: '36',
      },
      attemptId: null,
      attachmentId: null,
      state: 'disconnected',
      failure: 'verification_required',
      observedAt: null,
    });
  });

  it('clears host-local caches, backup jobs and active image builds of an already migrated database', async () => {
    const staged = await stage('v0.8.0');
    await query(
      staged,
      `INSERT INTO backup_jobs (id, ownerUserId, ownerLabel, optionsJson, status)
       VALUES ('backup-running', 'fixture-owner', 'Owner', '{}', 'running')`,
      true,
    );
    await query(
      staged,
      `INSERT INTO container_image_build_jobs
         (id, targetImage, baseImage, status, dockerfile, logTail)
       VALUES ('build-running', 'local/custom:1', 'redroid/redroid:14.0.0-latest',
               'running', 'FROM redroid/redroid:14.0.0-latest', 'Building.')`,
    );

    const summary = await prepareStagedOrchestratorDatabase(staged, {
      resourcePrefix: 'rebroid',
      imageExists: () => true,
    });

    expect(summary.appliedMigrations).toEqual([]);
    for (const table of [
      'backup_jobs',
      'docker_volume_sizes',
      'container_image_runtime_metadata',
    ]) {
      expect(await query(staged, `SELECT * FROM ${table}`)).toEqual([]);
    }
    expect(
      await query(
        staged,
        `SELECT id, status, error, logTail, finishedAt IS NOT NULL AS finished
         FROM container_image_build_jobs ORDER BY id`,
      ),
    ).toEqual([
      {
        id: 'build-gapps-14',
        status: 'succeeded',
        error: null,
        logTail: 'Build completed.',
        finished: 1,
      },
      {
        id: 'build-running',
        status: 'failed',
        error: 'Build interrupted by a restore.',
        logTail: 'Building.\nBuild failed: Build interrupted by a restore.',
        finished: 1,
      },
    ]);
    expect(
      await query(staged, 'SELECT id FROM container_image_build_recipes'),
    ).toEqual([{ id: 'recipe-gapps-14' }]);
  });

  it('prepares every committed release fixture', async () => {
    const fixtures = await releaseFixtures();
    expect(fixtures.map(({ label }) => label)).toContain('v0.8.0');

    for (const { label } of fixtures) {
      const staged = await stage(label);
      const eventsBefore = await query(
        staged,
        'SELECT id, runId, sequence FROM automation_run_events ORDER BY runId, sequence',
      );

      const summary = await prepareStagedOrchestratorDatabase(staged, {
        resourcePrefix: 'restored',
        imageExists: () => false,
      });

      expect(
        await query(staged, 'SELECT name FROM migrations ORDER BY id'),
      ).toEqual(knownOrchestratorMigrationNames().map((name) => ({ name })));
      expect(summary.devices.every(({ imageMissing }) => imageMissing)).toBe(
        true,
      );
      expect(
        await query(
          staged,
          `SELECT id FROM android_devices
           WHERE status != 'stopped' OR lifecycleStage != 'stopped' OR containerId IS NOT NULL
              OR containerName NOT LIKE 'restored-runtime-%'
              OR networkName NOT LIKE 'restored-net-%'
              OR volumeName NOT LIKE 'restored-data-%'
              OR json_extract(failure, '$.code') != 'runtime_image_missing'`,
        ),
      ).toEqual([]);
      expect(
        await query(staged, 'SELECT id FROM android_device_lifecycle_jobs'),
      ).toEqual([]);
      expect(
        await query(
          staged,
          "SELECT id FROM automation_runs WHERE status IN ('queued', 'running')",
        ),
      ).toEqual([]);
      const eventsAfter = await query(
        staged,
        'SELECT id, runId, sequence FROM automation_run_events ORDER BY runId, sequence',
      );
      expect(eventsAfter).toEqual(expect.arrayContaining(eventsBefore));
      expect(eventsAfter).toHaveLength(
        eventsBefore.length + summary.interruptedRuns,
      );
      expect(
        await query(
          staged,
          `SELECT run.id FROM automation_runs run
           WHERE run.lastEventSequence !=
             (SELECT COALESCE(MAX(sequence), 0) FROM automation_run_events WHERE runId = run.id)`,
        ),
      ).toEqual([]);
      expect(
        await query(
          staged,
          `SELECT id FROM external_android_devices
           WHERE attemptId IS NOT NULL
              OR json_extract(connection, '$.state') != 'disconnected'
              OR json_extract(connection, '$.failure') != 'verification_required'`,
        ),
      ).toEqual([]);
      expect(summary.externalDevices).toHaveLength(
        (await query(staged, 'SELECT id FROM external_android_devices')).length,
      );
    }
  });

  it('refuses a staged database that does not exist', async () => {
    await expect(
      prepareStagedOrchestratorDatabase(join(directory, 'missing.sqlite'), {
        resourcePrefix: 'rebroid',
        imageExists: () => true,
      }),
    ).rejects.toThrow();
    expect(existsSync(join(directory, 'missing.sqlite'))).toBe(false);
  });
});
