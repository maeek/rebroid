import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import type { DataSource } from 'typeorm';
import type { BackupJob as BackupJobView } from '@rebroid/core/contracts/backups';
import type { AndroidAppsBackupPort } from '../../../android-apps/contracts/android-apps-backup.port';
import {
  knownOrchestratorMigrationNames,
  orchestratorMigrations,
} from '../../../database/migrations';
import { SerializedSqliteDataSource } from '../../../database/serialized-sqlite-data-source';
import {
  diskLowRefusal,
  FakeHostDisk,
} from '../../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../../instance-admission/instance-admission.service';
import { BackupArchiveReader } from '../../archive/backup-archive-reader';
import { openBackupSecrets } from '../../archive/backup-secrets';
import { BackupFilesService } from '../../files/backup-files.service';
import { BackupJob } from '../entities/backup-job.entity';
import { BackupJobsRepository } from '../persistence/backup-jobs.repository';
import { BackupArchiveBuilder } from './backup-archive-builder.service';
import { BackupEstimateService } from './backup-estimate.service';
import { BackupJobService } from './backup-job.service';
import { BackupSourcesService } from './backup-sources.service';
import { setWorkflowKeyring } from '../../../database/workflow-keyring';
import { jobLogRecorder } from '../../../job-log/testing/job-log-recorder';

const PASSPHRASE = 'correct horse battery';
const WORKFLOW_KEY = 'ab'.repeat(32);
const APK = Buffer.from('apk-bytes');
const BUILD_FILE = 'b7e1c2d3-0000-4000-8000-000000000001.context';
const DEFINITION = 'virtual-machines/lab-1/machines/web-1.xml';
const APK_SHA = createHash('sha256').update(APK).digest('hex');
const boundary = 'rebroid-backup-test';

type Device = { id: string; name: string };

class FakeDevices implements AndroidAppsBackupPort {
  readonly started: string[] = [];
  readonly startFailures = new Map<string, string>();
  constructor(readonly devices: Device[]) {}
  async list() {
    return this.devices;
  }
  async start(id: string) {
    const failure = this.startFailures.get(id);
    if (failure) throw new ConflictException({ message: failure });
    this.started.push(id);
  }
}

function snapshotRequest(databasePath: string) {
  const database = readFileSync(databasePath);
  const head = (name: string, filename?: string) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"${filename ? `; filename="${filename}"` : ''}\r\n\r\n`;
  const body = Buffer.concat([
    Buffer.from(`${head('webSchemaVersion')}7\r\n${head('mfaKey')}mfa-key\r\n`),
    Buffer.from(head('database', 'web.sqlite')),
    database,
    Buffer.from(
      `\r\n${head('icons', 'device-1.png')}icon\r\n--${boundary}--\r\n`,
    ),
  ]);
  const request = Readable.from([body]) as Readable & {
    headers: Record<string, string>;
  };
  request.headers = {
    'content-type': `multipart/form-data; boundary=${boundary}`,
  };
  return request;
}

let directory: string;
let dataSource: DataSource;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-backup-jobs-'));
  setWorkflowKeyring(WORKFLOW_KEY);
  dataSource = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: join(directory, 'orchestrator.sqlite'),
    entities: [BackupJob],
    migrations: orchestratorMigrations,
    migrationsRun: true,
    prepareDatabase: (connection: { pragma(source: string): unknown }) => {
      connection.pragma('journal_mode = WAL');
    },
  }).initialize();
});

afterEach(async () => {
  await dataSource.destroy();
  setWorkflowKeyring(null);
  await rm(directory, { recursive: true, force: true });
});

async function setup(
  devices: Device[] = [],
  overrides: {
    /** The size the library names; the file keeps its own. */
    apkBytes?: number;
    /** Runs when the build asks for the APKs, after the databases. */
    onApks?: () => Promise<void>;
    externalAdbKeysDir?: string;
  } = {},
) {
  const settings = {
    'app.backups.dir': join(directory, 'backups'),
    'app.backups.externalAdbKeysDir': overrides.externalAdbKeysDir ?? '',
    'app.backups.web.databasePath': join(directory, 'web', 'web.sqlite'),
    'app.backups.web.deviceIconsDir': join(directory, 'web', 'device-icons'),
    'app.databasePath': join(directory, 'orchestrator.sqlite'),
    'app.settingsPath': join(directory, 'orchestrator-settings.json'),
    'app.runtimeSnapshotsDir': join(directory, 'runtime-snapshots'),
    'app.rebroidVersion': 'v0.9.0',
  };
  await writeFile(
    settings['app.settingsPath'],
    '{"removeRuntimeOnStop":false}',
  );
  await mkdir(join(settings['app.runtimeSnapshotsDir'], 'app-1'), {
    recursive: true,
  });
  await writeFile(
    join(settings['app.runtimeSnapshotsDir'], 'app-1', 'snapshot.json'),
    '{"ok":true}',
  );
  await writeFile(join(directory, `${APK_SHA}.apk`), APK);
  const config = {
    get: (key: keyof typeof settings) => settings[key],
    getOrThrow: (key: keyof typeof settings) => settings[key],
  };
  const fakeDevices = new FakeDevices(devices);
  const apks = {
    listStoredApks: async () => [
      {
        sha256: APK_SHA,
        sizeBytes: overrides.apkBytes ?? APK.length,
        filePath: join(directory, `${APK_SHA}.apk`),
      },
    ],
  };
  const files = new BackupFilesService(config as never);
  const sources = new BackupSourcesService(dataSource, config as never);
  await mkdir(join(directory, 'image-build-context'));
  const buildFile = join(directory, 'image-build-context', BUILD_FILE);
  await writeFile(buildFile, 'FROM scratch');
  const buildFiles = {
    listStoredBuildFiles: async () => [
      {
        sha256: createHash('sha256').update('FROM scratch').digest('hex'),
        sizeBytes: 12,
        filePath: buildFile,
      },
      {
        sha256: 'gone',
        sizeBytes: 0,
        filePath: join(directory, 'image-build-context', 'gone.context'),
      },
    ],
  };
  const estimates = new BackupEstimateService(apks, buildFiles, sources, files);
  const definitions = {
    read: async () => ({
      files: [{ path: DEFINITION, content: '<domain/>' }],
      gaps: [{ host: 'Attic', reason: 'away' as const }],
    }),
  };
  const jobLog = jobLogRecorder();
  const builder = new BackupArchiveBuilder(
    apks,
    buildFiles,
    [definitions],
    sources,
    files,
    config as never,
    { N: 1024, r: 8, p: 1 },
  );
  const admission = new InstanceAdmissionService();
  const disk = new FakeHostDisk();
  const service = new BackupJobService(
    new BackupJobsRepository(dataSource.getRepository(BackupJob)),
    files,
    estimates,
    builder,
    fakeDevices,
    admission,
    disk,
    jobLog.log,
    { snapshotTimeoutMs: 60_000, progressIntervalMs: 0 },
  );
  if (overrides.onApks) {
    const build = builder.build.bind(builder);
    builder.build = (request) =>
      build({
        ...request,
        onPhase: async (phase) => {
          await request.onPhase(phase);
          if (phase === 'apks') await overrides.onApks?.();
        },
      });
  }
  await service.onModuleInit();

  const webDatabase = join(directory, 'web-source.sqlite');
  const web = new DatabaseSync(webDatabase);
  web.exec(
    "CREATE TABLE users (id TEXT); INSERT INTO users VALUES ('admin'); PRAGMA user_version = 7;",
  );
  web.close();
  return {
    service,
    devices: fakeDevices,
    admission,
    disk,
    jobLog,
    backups: settings['app.backups.dir'],
    createAndUpload: async (
      options: { includeUploads?: boolean },
      ...passphrase: [string | undefined] | []
    ) => {
      const job = await service.create({
        options,
        passphrase: passphrase.length ? passphrase[0] : PASSPHRASE,
        requestedBy: { userId: 'admin', label: 'Admin' },
      });
      expect(job).toMatchObject({
        status: 'queued',
        phase: 'awaiting_web_snapshot',
      });
      await service.receiveWebSnapshot(job.id, snapshotRequest(webDatabase));
      return job;
    },
  };
}

async function settled(service: BackupJobService, id: string) {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const job = await service.get(id);
    if (job.status !== 'queued' && job.status !== 'running') return job;
    await delay(10);
  }
  throw new Error('The backup job did not finish.');
}

async function readEntry(reader: BackupArchiveReader, name: string) {
  const chunks: Buffer[] = [];
  for await (const chunk of await reader.openEntry(name))
    chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function filesIn(path: string) {
  return (await readdir(path)).filter((name) => !name.startsWith('.'));
}

describe('BackupJobService', () => {
  it('writes a complete backup that reads back with every entry, the manifest and the keys, all encrypted', async () => {
    const { service, createAndUpload, backups, jobLog } = await setup();
    const job = await createAndUpload({});
    const done = await settled(service, job.id);

    expect(done).toMatchObject({
      status: 'completed',
      phase: 'done',
      error: null,
      devicesNotRestarted: [],
      ownerLabel: 'Admin',
    });
    expect(done.fileName).toMatch(/^rebroid-backup-\d{8}T\d{6}Z\.zip$/);
    expect(await filesIn(backups)).toEqual([done.fileName]);
    // A host that is away does not fail the backup, but its log says so.
    expect(jobLog.jobs[0]!.lines).toContainEqual(
      expect.stringMatching(/^warning: Host Attic did not answer/),
    );

    const reader = await BackupArchiveReader.open(
      join(backups, done.fileName!),
    );
    try {
      const manifest = await reader.unlock({ passphrase: PASSPHRASE });
      await reader.verify(manifest);
      expect(manifest).toMatchObject({
        formatVersion: 3,
        encrypted: true,
        rebroidVersion: 'v0.9.0',
        web: { schemaVersion: 7 },
        orchestrator: { migrations: knownOrchestratorMigrationNames() },
        options: {
          includeDeviceData: false,
          includeApks: true,
          includeExternalAdbKey: false,
        },
        apks: [{ sha256: APK_SHA, entry: `apks/${APK_SHA}.apk` }],
        buildFiles: [{ name: BUILD_FILE, sizeBytes: 12 }],
        definitions: {
          files: [{ entry: `definitions/${DEFINITION}`, sizeBytes: 9 }],
          gaps: [{ host: 'Attic', reason: 'away' }],
        },
        volumes: [],
        skippedDevices: [],
        secrets: { contents: ['workflowKeyring', 'mfaKey'] },
      });
      // Without the passphrase not even the names of the entries show.
      expect(
        reader.entries.every(({ name }) =>
          /^(manifest\.json|content\/(\d+|manifest))$/.test(name),
        ),
      ).toBe(true);
      expect(manifest.entries.map((entry) => entry.name).sort()).toEqual(
        [
          'apks/' + APK_SHA + '.apk',
          `build-files/${BUILD_FILE}`,
          `definitions/${DEFINITION}`,
          'orchestrator/orchestrator-settings.json',
          'orchestrator/orchestrator.sqlite',
          'orchestrator/runtime-snapshots/app-1/snapshot.json',
          'secrets.sealed',
          'web/device-icons/device-1.png',
          'web/web.sqlite',
        ].sort(),
      );
      await expect(
        openBackupSecrets(
          await readEntry(reader, 'secrets.sealed'),
          undefined,
          manifest.secrets,
        ),
      ).resolves.toEqual({ workflowKeyring: WORKFLOW_KEY, mfaKey: 'mfa-key' });

      const extracted = join(directory, 'restored.sqlite');
      await writeFile(
        extracted,
        await readEntry(reader, 'orchestrator/orchestrator.sqlite'),
      );
      const orchestrator = new DatabaseSync(extracted, { readOnly: true });
      expect(orchestrator.prepare('SELECT id FROM backup_jobs').all()).toEqual([
        { id: job.id },
      ]);
      orchestrator.close();
      await writeFile(extracted, await readEntry(reader, 'web/web.sqlite'));
      const web = new DatabaseSync(extracted, { readOnly: true });
      expect(web.prepare('PRAGMA user_version').get()).toEqual({
        user_version: 7,
      });
      web.close();
    } finally {
      reader.close();
    }
  });

  it.each([[''], [undefined]])(
    'writes a readable backup without a passphrase for %p',
    async (passphrase) => {
      {
        const { service, createAndUpload, backups } = await setup();
        const done = await settled(
          service,
          (await createAndUpload({}, passphrase)).id,
        );
        expect(done.status).toBe('completed');

        const reader = await BackupArchiveReader.open(
          join(backups, done.fileName!),
        );
        try {
          const manifest = await reader.unlock();
          await reader.verify(manifest);
          expect(manifest).toMatchObject({
            formatVersion: 3,
            encrypted: false,
          });
          expect(manifest.secrets).toEqual({
            entry: 'secrets.sealed',
            contents: ['workflowKeyring', 'mfaKey'],
            protection: 'none',
          });
          await expect(
            openBackupSecrets(
              await readEntry(reader, 'secrets.sealed'),
              undefined,
              manifest.secrets,
            ),
          ).resolves.toEqual({
            workflowKeyring: WORKFLOW_KEY,
            mfaKey: 'mfa-key',
          });
        } finally {
          reader.close();
        }
      }
    },
  );

  it('leaves uploaded files out when asked', async () => {
    const { service, createAndUpload, backups } = await setup();
    const done = await settled(
      service,
      (await createAndUpload({ includeUploads: false })).id,
    );
    expect(done.status).toBe('completed');

    const reader = await BackupArchiveReader.open(
      join(backups, done.fileName!),
    );
    try {
      const manifest = await reader.unlock({ passphrase: PASSPHRASE });
      expect(manifest.options.includeApks).toBe(false);
      expect(manifest.apks).toEqual([]);
      expect(manifest.buildFiles).toEqual([]);
      expect(
        manifest.entries.filter(({ name }) => /^(apks|build-files)/.test(name)),
      ).toEqual([]);
    } finally {
      reader.close();
    }
  });

  it('includes the external ADB key of a server that has one', async () => {
    const externalAdbKeysDir = join(directory, 'adb-keys');
    await mkdir(externalAdbKeysDir);
    await writeFile(join(externalAdbKeysDir, 'adbkey'), 'private');
    const { service, createAndUpload, backups } = await setup([], {
      externalAdbKeysDir,
    });
    const done = await settled(service, (await createAndUpload({})).id);
    expect(done.status).toBe('completed');

    const reader = await BackupArchiveReader.open(
      join(backups, done.fileName!),
    );
    try {
      const manifest = await reader.unlock({ passphrase: PASSPHRASE });
      expect(manifest.options.includeExternalAdbKey).toBe(true);
      expect(manifest.secrets.contents).toContain('externalAdbKey');
    } finally {
      reader.close();
    }
  });

  it('fails without leaving a file or a detail of the server', async () => {
    const { service, createAndUpload, backups } = await setup([], {
      onApks: async () => {
        throw new Error('disk exploded at /secret/path');
      },
    });
    const done = await settled(service, (await createAndUpload({})).id);

    expect(done).toMatchObject({
      status: 'failed',
      error: 'The backup failed. Check the orchestrator log for details.',
    });
    expect(await filesIn(backups)).toEqual([]);
  });

  it('cancels a running backup and removes its partial file', async () => {
    let building!: () => void;
    let goOn!: () => void;
    const started = new Promise<void>((resolve) => {
      building = resolve;
    });
    const { service, createAndUpload, backups } = await setup([], {
      onApks: () => {
        building();
        return new Promise<void>((resolve) => {
          goOn = resolve;
        });
      },
    });
    const job = await createAndUpload({});
    await started;
    expect(await filesIn(backups)).toEqual([
      expect.stringMatching(/\.partial$/),
    ]);

    const cancelling = service.cancel(job.id);
    // The cancellation reaches the build before the build goes on.
    await delay(20);
    goOn();

    expect(await cancelling).toMatchObject({
      status: 'cancelled',
      phase: 'done',
    });
    expect(await filesIn(backups)).toEqual([]);
  });

  it('cancels a job still waiting for the web snapshot', async () => {
    const { service } = await setup();
    const job = await service.create({
      options: {},
      passphrase: PASSPHRASE,
      requestedBy: { userId: 'admin', label: 'Admin' },
    });
    await expect(service.cancel(job.id)).resolves.toMatchObject({
      status: 'cancelled',
    });
    await expect(service.cancel(job.id)).rejects.toThrow('no longer active');
  });

  it('runs one job at a time', async () => {
    const { service } = await setup();
    const request = {
      options: {},
      passphrase: PASSPHRASE,
      requestedBy: { userId: 'admin', label: 'Admin' },
    };
    await service.create(request);
    await expect(service.create(request)).rejects.toMatchObject({
      response: { code: 'backup_in_progress' },
    });
  });

  it('tells listeners when a backup starts, so a restore check is discarded', async () => {
    const { service } = await setup();
    const starts: string[] = [];
    service.onBackupStarting(async () => {
      starts.push('started');
    });
    const request = {
      options: {},
      passphrase: PASSPHRASE,
      requestedBy: { userId: 'admin', label: 'Admin' },
    };
    await expect(
      service.create({ ...request, passphrase: 'short' }),
    ).rejects.toMatchObject({ status: 400 });
    expect(starts).toEqual([]);

    await service.create(request);

    expect(starts).toEqual(['started']);
  });

  it('estimates from what the databases, icons and uploads hold', async () => {
    const { service } = await setup();
    const empty = await service.estimate({});
    expect(empty.configurationBytes).toBeLessThan(2 * 1024 * 1024);
    expect(empty.uploads).toEqual({ count: 3, sizeBytes: APK.length + 12 });
    expect(empty.estimatedBytes).toBe(
      empty.configurationBytes + empty.uploads.sizeBytes,
    );

    await mkdir(join(directory, 'web', 'device-icons'), { recursive: true });
    await writeFile(join(directory, 'web', 'web.sqlite'), Buffer.alloc(5_000));
    await writeFile(
      join(directory, 'web', 'device-icons', 'app.png'),
      Buffer.alloc(300),
    );
    const withWeb = await service.estimate({ includeUploads: false });
    expect(withWeb.estimatedBytes).toBe(empty.configurationBytes + 5_300);
  });

  it('leaves out the WAL and the free pages of the database, which a backup does not hold', async () => {
    const { service } = await setup();
    const before = await service.estimate({});
    await dataSource.query('CREATE TABLE filler (content BLOB)');
    await dataSource.query(
      'INSERT INTO filler (content) VALUES (zeroblob(1000000))',
    );
    const filled = await service.estimate({});
    expect(
      filled.configurationBytes - before.configurationBytes,
    ).toBeGreaterThanOrEqual(1_000_000);
    expect(filled.configurationBytes - before.configurationBytes).toBeLessThan(
      1_100_000,
    );

    await dataSource.query('DROP TABLE filler');
    const dropped = await service.estimate({});
    expect(dropped.configurationBytes).toBe(before.configurationBytes);
  });

  it('refuses a backup that will not fit before creating a job', async () => {
    const { service } = await setup([], {
      apkBytes: Number.MAX_SAFE_INTEGER / 2,
    });
    await expect(
      service.create({
        options: {},
        passphrase: PASSPHRASE,
        requestedBy: { userId: 'admin', label: 'Admin' },
      }),
    ).rejects.toMatchObject({
      status: 507,
      response: { code: 'insufficient_space' },
    });
    await expect(service.list()).resolves.toEqual([]);
    await expect(
      service.create({
        options: { includeUploads: false },
        passphrase: PASSPHRASE,
        requestedBy: { userId: 'admin', label: 'Admin' },
      }),
    ).resolves.toMatchObject({ status: 'queued' });
  });

  it('refuses short passphrases and new backups while a restore holds admission', async () => {
    const { service, admission } = await setup();
    await expect(
      service.create({
        options: {},
        passphrase: 'short',
        requestedBy: { userId: 'admin', label: 'Admin' },
      }),
    ).rejects.toMatchObject({ response: { fields: ['passphrase'] } });
    await admission.close();
    await expect(
      service.create({
        options: {},
        passphrase: PASSPHRASE,
        requestedBy: { userId: 'admin', label: 'Admin' },
      }),
    ).rejects.toMatchObject({ response: { code: 'restore_in_progress' } });
  });

  it('refuses a backup on a full disk, asking about the backups directory', async () => {
    const { service, disk, backups } = await setup();
    disk.full = true;

    await expect(
      service.create({
        options: {},
        passphrase: PASSPHRASE,
        requestedBy: { userId: 'admin', label: 'Admin' },
      }),
    ).rejects.toEqual(diskLowRefusal);
    expect(disk.asked).toEqual([{ writesTo: backups }]);
    expect(await service.list()).toEqual([]);
  });

  it('fails a job whose snapshot never arrives', async () => {
    const { service } = await setup();
    (
      service as unknown as { timing: { snapshotTimeoutMs: number } }
    ).timing.snapshotTimeoutMs = 5;
    const job: BackupJobView = await service.create({
      options: {},
      passphrase: PASSPHRASE,
      requestedBy: { userId: 'admin', label: 'Admin' },
    });
    await expect(settled(service, job.id)).resolves.toMatchObject({
      status: 'failed',
      error: 'Web did not hand over its database snapshot in time.',
    });
  });

  it('lists jobs of older releases, whatever they recorded about devices', async () => {
    const { service } = await setup();
    const repository = dataSource.getRepository(BackupJob);
    const notRestarted = {
      deviceId: 'app-1',
      name: 'Signal',
      message: 'Open device limit reached (1/1).',
    };
    for (const [id, notRestartedDevicesJson] of [
      ['mixed', JSON.stringify([notRestarted, { name: 1 }, 'app-2'])],
      ['garbled', '{not json'],
    ])
      await repository.save(
        repository.create({
          id,
          ownerUserId: 'admin',
          ownerLabel: 'Admin',
          optionsJson: '{"includeDeviceData":true,"runningDevices":"stop"}',
          status: 'completed',
          phase: 'done',
          skippedDevicesJson: '[{"applicationId":"app-3"}]',
          notRestartedDevicesJson,
        }),
      );

    expect(await service.list()).toHaveLength(2);
    await expect(service.get('mixed')).resolves.toMatchObject({
      devicesNotRestarted: [notRestarted],
    });
    await expect(service.get('garbled')).resolves.toMatchObject({
      devicesNotRestarted: [],
    });
  });

  it('fails jobs a restart interrupted, removes their partial file and starts the devices an older release stopped', async () => {
    const { service, devices, backups } = await setup();
    const repository = dataSource.getRepository(BackupJob);
    await repository.save(
      repository.create({
        id: 'interrupted',
        ownerUserId: 'admin',
        ownerLabel: 'Admin',
        optionsJson: '{}',
        status: 'running',
        phase: 'volumes',
        fileName: 'rebroid-backup-20261213T000000Z.zip',
        stoppedDeviceIdsJson: '["app-1","app-2"]',
      }),
    );
    await writeFile(
      join(backups, 'rebroid-backup-20261213T000000Z.zip.partial'),
      'x',
    );

    await service.onModuleInit();
    await service.onApplicationBootstrap();

    await expect(service.get('interrupted')).resolves.toMatchObject({
      status: 'failed',
      error: 'The backup was interrupted by an orchestrator restart.',
    });
    expect(await filesIn(backups)).toEqual([]);
    expect(devices.started).toEqual(['app-1', 'app-2']);
  });

  it('records the devices of an interrupted job it could not start again', async () => {
    const { service, devices } = await setup([
      { id: 'app-1', name: 'Device app-1' },
    ]);
    devices.startFailures.set('app-1', 'Open device limit reached (1/1).');
    const repository = dataSource.getRepository(BackupJob);
    await repository.save(
      repository.create({
        id: 'interrupted',
        ownerUserId: 'admin',
        ownerLabel: 'Admin',
        optionsJson: '{}',
        status: 'running',
        phase: 'volumes',
        stoppedDeviceIdsJson: '["app-1"]',
      }),
    );

    await service.onModuleInit();
    await service.onApplicationBootstrap();

    await expect(service.get('interrupted')).resolves.toMatchObject({
      status: 'failed',
      devicesNotRestarted: [
        {
          deviceId: 'app-1',
          name: 'Device app-1',
          message: 'Open device limit reached (1/1).',
        },
      ],
    });
  });
});
