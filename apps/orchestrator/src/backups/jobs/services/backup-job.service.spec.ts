import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import type { DataSource } from 'typeorm';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../../android-apps/contracts/android-application-status';
import type {
  AndroidAppsBackupPort,
  BackupDevice,
} from '../../../android-apps/contracts/android-apps-backup.port';
import {
  knownOrchestratorMigrationNames,
  orchestratorMigrations,
} from '../../../database/migrations';
import { SerializedSqliteDataSource } from '../../../database/serialized-sqlite-data-source';
import type { DockerVolumeArchivePort } from '../../../docker/contracts/docker-volume-archive.port';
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
import { BackupJobService, type BackupJobView } from './backup-job.service';
import { BackupSourcesService } from './backup-sources.service';
import { setWorkflowKeyring } from '../../../database/workflow-keyring';
import { jobLogRecorder } from '../../../job-log/testing/job-log-recorder';

const PASSPHRASE = 'correct horse battery';
const WORKFLOW_KEY = 'ab'.repeat(32);
const APK = Buffer.from('apk-bytes');
const APK_SHA = createHash('sha256').update(APK).digest('hex');
const boundary = 'rebroid-backup-test';

class FakeDevices implements AndroidAppsBackupPort {
  readonly stopped: string[] = [];
  readonly started: string[] = [];
  readonly reserved: string[] = [];
  readonly reservations = new Set<string>();
  stopFailures = new Set<string>();
  readonly startFailures = new Map<string, string>();
  constructor(readonly devices: BackupDevice[]) {}
  async listDevices() {
    return this.devices.map((device) => ({ ...device }));
  }
  async stopAndWait(id: string, signal: AbortSignal) {
    signal.throwIfAborted();
    if (this.stopFailures.has(id)) throw new Error('Stop failed.');
    this.stopped.push(id);
    const device = this.devices.find((candidate) => candidate.id === id)!;
    device.status = AndroidApplicationStatus.Stopped;
    device.lifecycleStage = AndroidApplicationLifecycleStage.Stopped;
  }
  async withBackupReservation<T>(id: string, operation: () => Promise<T>) {
    const device = this.devices.find((candidate) => candidate.id === id)!;
    if (device.status !== AndroidApplicationStatus.Stopped)
      throw new Error('busy');
    this.reserved.push(id);
    this.reservations.add(id);
    try {
      return await operation();
    } finally {
      this.reservations.delete(id);
    }
  }
  async start(id: string) {
    const failure = this.startFailures.get(id);
    if (failure) throw new ConflictException({ message: failure });
    this.started.push(id);
  }
}

const device = (
  id: string,
  status: AndroidApplicationStatus,
  volumeNames: string[],
): BackupDevice => ({
  id,
  name: `Device ${id}`,
  ownerUserId: 'user-1',
  status,
  lifecycleStage:
    status === AndroidApplicationStatus.Running
      ? AndroidApplicationLifecycleStage.Ready
      : AndroidApplicationLifecycleStage.Stopped,
  containerImage: 'redroid/redroid:14',
  persistentVolumes: volumeNames.map((volumeName, index) => ({
    volumeName,
    profiles: [index === 0 ? 'default' : `profile-${index}`],
    active: index === 0,
  })),
});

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
  devices: BackupDevice[],
  overrides: {
    volumeBytes?: number;
    exportVolume?: DockerVolumeArchivePort['exportVolume'];
    missingVolumes?: string[];
  } = {},
) {
  const settings = {
    'app.backups.dir': join(directory, 'backups'),
    'app.backups.externalAdbKeysDir': '',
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
  const exported: string[] = [];
  const volumes = {
    helperAvailable: async () => true,
    volumeExists: async (name: string) =>
      !overrides.missingVolumes?.includes(name),
    exportVolume:
      overrides.exportVolume ??
      (async ({ volumeName, consume, signal }) => {
        exported.push(volumeName);
        await consume(
          Readable.from([Buffer.from(`tar:${volumeName}`)]),
          signal,
        );
      }),
  } as unknown as DockerVolumeArchivePort;
  const volumeSizes = {
    getCachedVolumeSizes: async (names: readonly string[]) =>
      names.map((volumeName) => ({
        volumeName,
        bytes: overrides.volumeBytes ?? 1024,
        measuredAt: '2026-12-13T00:00:00.000Z',
        state: 'measured',
        failure: null,
      })),
  };
  const apks = {
    listStoredApks: async () => [
      {
        sha256: APK_SHA,
        sizeBytes: APK.length,
        filePath: join(directory, `${APK_SHA}.apk`),
      },
    ],
  };
  const files = new BackupFilesService(config as never);
  const sources = new BackupSourcesService(dataSource, config as never);
  const estimates = new BackupEstimateService(
    fakeDevices,
    volumeSizes as never,
    apks,
    sources,
    files,
  );
  const builder = new BackupArchiveBuilder(
    fakeDevices,
    volumes,
    apks,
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
    volumes,
    admission,
    disk,
    jobLogRecorder().log,
    { snapshotTimeoutMs: 60_000, progressIntervalMs: 0 },
  );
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
    exported,
    admission,
    disk,
    backups: settings['app.backups.dir'],
    createAndUpload: async (
      options: Record<string, unknown>,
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
  it('writes a complete backup that reads back with every entry, the manifest and the sealed secrets', async () => {
    const { service, createAndUpload, backups, devices, exported } =
      await setup([
        device('app-1', AndroidApplicationStatus.Stopped, ['vol-1', 'vol-1b']),
      ]);
    const job = await createAndUpload({ includeDeviceData: true });
    const done = await settled(service, job.id);

    expect(done).toMatchObject({
      status: 'completed',
      phase: 'done',
      error: null,
      skippedDevices: [],
      stoppedDeviceIds: [],
      ownerLabel: 'Admin',
    });
    expect(done.fileName).toMatch(/^rebroid-backup-\d{8}T\d{6}Z\.zip$/);
    expect(await filesIn(backups)).toEqual([done.fileName]);
    expect(exported).toEqual(['vol-1', 'vol-1b']);
    expect(devices.reserved).toEqual(['app-1']);
    expect(devices.reservations.size).toBe(0);

    const reader = await BackupArchiveReader.open(
      join(backups, done.fileName!),
    );
    try {
      const manifest = await reader.readManifest();
      await reader.verify(manifest);
      expect(manifest).toMatchObject({
        rebroidVersion: 'v0.9.0',
        web: { schemaVersion: 7 },
        orchestrator: { migrations: knownOrchestratorMigrationNames() },
        options: { includeDeviceData: true, includeApks: true },
        apks: [{ sha256: APK_SHA, entry: `apks/${APK_SHA}.apk` }],
        volumes: [
          {
            entry: 'volumes/0.tar.zst',
            applicationId: 'app-1',
            profiles: ['default'],
          },
          {
            entry: 'volumes/1.tar.zst',
            applicationId: 'app-1',
            profiles: ['profile-1'],
          },
        ],
        secrets: { contents: ['workflowKeyring', 'mfaKey'] },
      });
      expect(reader.entries.map((entry) => entry.name).sort()).toEqual(
        [
          'apks/' + APK_SHA + '.apk',
          'manifest.json',
          'orchestrator/orchestrator-settings.json',
          'orchestrator/orchestrator.sqlite',
          'orchestrator/runtime-snapshots/app-1/snapshot.json',
          'secrets.sealed',
          'volumes/0.tar.zst',
          'volumes/1.tar.zst',
          'web/device-icons/device-1.png',
          'web/web.sqlite',
        ].sort(),
      );
      await expect(readEntry(reader, 'volumes/1.tar.zst')).resolves.toEqual(
        Buffer.from('tar:vol-1b'),
      );
      await expect(
        openBackupSecrets(
          await readEntry(reader, 'secrets.sealed'),
          PASSPHRASE,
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
    'stores the keys without a passphrase for %p',
    async (passphrase) => {
      {
        const { service, createAndUpload, backups } = await setup([]);
        const done = await settled(
          service,
          (await createAndUpload({}, passphrase)).id,
        );
        expect(done.status).toBe('completed');

        const reader = await BackupArchiveReader.open(
          join(backups, done.fileName!),
        );
        try {
          const manifest = await reader.readManifest();
          await reader.verify(manifest);
          expect(manifest.formatVersion).toBe(2);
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

  it('stops running devices for the copy and starts them again', async () => {
    const { service, createAndUpload, devices } = await setup([
      device('app-1', AndroidApplicationStatus.Running, ['vol-1']),
      device('app-2', AndroidApplicationStatus.Stopped, ['vol-2']),
    ]);
    const job = await createAndUpload({
      includeDeviceData: true,
      runningDevices: 'stop',
    });
    const done = await settled(service, job.id);

    expect(done).toMatchObject({
      status: 'completed',
      stoppedDeviceIds: ['app-1'],
      skippedDevices: [],
    });
    expect(devices.stopped).toEqual(['app-1']);
    expect(devices.reserved.sort()).toEqual(['app-1', 'app-2']);
    expect(devices.started).toEqual(['app-1']);
    expect(devices.reservations.size).toBe(0);
  });

  it('records the stopped devices it could not start again, such as an owner at the open-device limit', async () => {
    const { service, createAndUpload, devices } = await setup([
      device('app-1', AndroidApplicationStatus.Running, ['vol-1']),
      device('app-2', AndroidApplicationStatus.Running, ['vol-2']),
    ]);
    devices.startFailures.set(
      'app-1',
      'Open device limit reached (1/1). Disconnect or stop a device before opening another.',
    );
    const job = await createAndUpload({
      includeDeviceData: true,
      runningDevices: 'stop',
    });
    const done = await settled(service, job.id);

    expect(done).toMatchObject({
      status: 'completed',
      devicesNotRestarted: [
        {
          deviceId: 'app-1',
          name: 'Device app-1',
          message:
            'Open device limit reached (1/1). Disconnect or stop a device before opening another.',
        },
      ],
    });
    expect(devices.started).toEqual(['app-2']);
  });

  it('skips running devices, and devices that fail to stop, with the reason', async () => {
    const { service, createAndUpload, devices, exported } = await setup([
      device('app-1', AndroidApplicationStatus.Running, ['vol-1']),
      device('app-2', AndroidApplicationStatus.Stopped, ['vol-2']),
    ]);
    const skipped = await settled(
      service,
      (await createAndUpload({ includeDeviceData: true })).id,
    );
    expect(skipped.skippedDevices).toEqual([
      expect.objectContaining({ applicationId: 'app-1', reason: 'running' }),
    ]);
    expect(devices.stopped).toEqual([]);
    expect(devices.started).toEqual([]);
    expect(exported).toEqual(['vol-2']);

    devices.stopFailures.add('app-1');
    const failedStop = await settled(
      service,
      (
        await createAndUpload({
          includeDeviceData: true,
          runningDevices: 'stop',
        })
      ).id,
    );
    expect(failedStop.skippedDevices).toEqual([
      expect.objectContaining({
        applicationId: 'app-1',
        reason: 'stop_failed',
      }),
    ]);
  });

  it('records a missing volume as a skipped device', async () => {
    const { service, createAndUpload } = await setup(
      [device('app-1', AndroidApplicationStatus.Stopped, ['vol-1'])],
      { missingVolumes: ['vol-1'] },
    );
    const done = await settled(
      service,
      (await createAndUpload({ includeDeviceData: true })).id,
    );
    expect(done).toMatchObject({
      status: 'completed',
      skippedDevices: [
        expect.objectContaining({
          applicationId: 'app-1',
          reason: 'volume_missing',
        }),
      ],
    });
  });

  it('fails without leaving a file, releases claims and starts stopped devices again', async () => {
    const { service, createAndUpload, devices, backups } = await setup(
      [device('app-1', AndroidApplicationStatus.Running, ['vol-1'])],
      {
        exportVolume: async () => {
          throw new Error('helper exploded at /secret/path');
        },
      },
    );
    const done = await settled(
      service,
      (
        await createAndUpload({
          includeDeviceData: true,
          runningDevices: 'stop',
        })
      ).id,
    );

    expect(done).toMatchObject({
      status: 'failed',
      error: 'The backup failed. Check the orchestrator log for details.',
    });
    expect(await readdir(backups)).not.toContainEqual(
      expect.stringMatching(/zip/),
    );
    expect(devices.reservations.size).toBe(0);
    expect(devices.started).toEqual(['app-1']);
  });

  it('cancels a running backup, removes its partial file and starts stopped devices again', async () => {
    let exporting!: () => void;
    const started = new Promise<void>((resolve) => {
      exporting = resolve;
    });
    const { service, createAndUpload, devices, backups } = await setup(
      [device('app-1', AndroidApplicationStatus.Running, ['vol-1'])],
      {
        exportVolume: async ({ consume, signal }) => {
          const stream = new PassThrough();
          stream.write(Buffer.alloc(1024));
          exporting();
          await consume(stream, signal);
        },
      },
    );
    const job = await createAndUpload({
      includeDeviceData: true,
      runningDevices: 'stop',
    });
    await started;
    const partial = (await readdir(backups)).find((name) =>
      name.endsWith('.partial'),
    );
    expect(partial).toBeDefined();

    const cancelled = await service.cancel(job.id);

    expect(cancelled).toMatchObject({ status: 'cancelled', phase: 'done' });
    expect(await filesIn(backups)).toEqual([]);
    expect(devices.reservations.size).toBe(0);
    expect(devices.started).toEqual(['app-1']);
  });

  it('cancels a job still waiting for the web snapshot', async () => {
    const { service } = await setup([]);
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
    const { service } = await setup([]);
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
    const { service } = await setup([]);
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

  it('refuses a backup that will not fit before creating a job', async () => {
    const { service } = await setup(
      [device('app-1', AndroidApplicationStatus.Stopped, ['vol-1'])],
      { volumeBytes: Number.MAX_SAFE_INTEGER / 2 },
    );
    await expect(
      service.create({
        options: { includeDeviceData: true },
        passphrase: PASSPHRASE,
        requestedBy: { userId: 'admin', label: 'Admin' },
      }),
    ).rejects.toMatchObject({
      status: 507,
      response: { code: 'insufficient_space' },
    });
    await expect(service.list()).resolves.toEqual([]);
  });

  it('refuses short passphrases and new backups while a restore holds admission', async () => {
    const { service, admission } = await setup([]);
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
    const { service, disk, backups } = await setup([]);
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
    const { service } = await setup([]);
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

  it('reads back only well-formed skipped devices from a stored job', async () => {
    const { service } = await setup([]);
    const repository = dataSource.getRepository(BackupJob);
    const skipped = {
      applicationId: 'app-1',
      name: 'Signal',
      reason: 'running',
      message: 'The device was running.',
    };
    for (const [id, skippedDevicesJson] of [
      ['mixed', JSON.stringify([skipped, { name: 1 }, 'app-2'])],
      ['garbled', '{not json'],
    ])
      await repository.save(
        repository.create({
          id,
          ownerUserId: 'admin',
          ownerLabel: 'Admin',
          optionsJson: '{}',
          status: 'completed',
          phase: 'done',
          skippedDevicesJson,
        }),
      );

    await expect(service.get('mixed')).resolves.toMatchObject({
      skippedDevices: [skipped],
    });
    await expect(service.get('garbled')).resolves.toMatchObject({
      skippedDevices: [],
    });
  });

  it('fails jobs a restart interrupted, removes their partial file and starts their stopped devices', async () => {
    const { service, devices, backups } = await setup([]);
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
      device('app-1', AndroidApplicationStatus.Stopped, ['vol-1']),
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
