import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { BackupArchiveReader } from '../../archive/backup-archive-reader';
import { BackupArchiveWriter } from '../../archive/backup-archive-writer';
import { DEFAULT_BACKUP_OPTIONS } from '../../archive/backup-options';
import {
  manifestJson,
  releasedManifest,
} from '../../archive/testing/released-formats';
import { BackupFilesService } from '../../files/backup-files.service';
import { prepareStagedOrchestratorDatabase } from '../orchestrator-staged-preparer';
import {
  RestoreRefusedError,
  type RestoreStagerPort,
  type RestoreStagingResult,
} from '../restore-stager.port';
import {
  RestorePreflightService,
  type RestorePreflightView,
} from './restore-preflight.service';

const fixtureDatabase = join(
  __dirname,
  '../../../../test/fixtures/releases/v0.7.0/orchestrator.sqlite',
);
const fixtureImage = 'rebroid/redroid:14.0.0-gapps';
const signalId = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';
const bankingId = '9e7c4a10-2b8d-4d3e-8f60-1a2b3c4d5e02';
const scratchId = 'c41d5e6f-7a8b-4c9d-a0e1-f2a3b4c5d603';
const signalVolume = 'rebroid-data-6b3f0d2a4c1e-default';
const backupName = 'rebroid-backup-20261201T100000Z.zip';
const volumeBytes = 1_000;
const sha256 = (data: Buffer) =>
  createHash('sha256').update(data).digest('hex');

/** Extracts the backed-up orchestrator database and prepares it for real; web is canned. */
class FakeStager implements RestoreStagerPort {
  readonly requests: Array<{ archivePath: string; passphrase?: string }> = [];
  onProgressReported?: () => void;
  gate: Promise<void> | null = null;
  failure: Error | null = null;

  async stage(request: Parameters<RestoreStagerPort['stage']>[0]) {
    this.requests.push(request);
    request.onPhase?.('verifying');
    request.onProgress?.({ bytesVerified: 400, totalBytes: 1_000 });
    this.onProgressReported?.();
    if (this.gate) await this.gate;
    request.signal.throwIfAborted();
    if (this.failure) throw this.failure;
    const reader = await BackupArchiveReader.open(request.archivePath);
    try {
      const manifest = await reader.unlock();
      const database = join(
        request.stagingDir,
        'staged/orchestrator/orchestrator.sqlite',
      );
      await mkdir(join(request.stagingDir, 'staged/orchestrator'), {
        recursive: true,
      });
      await pipeline(
        await reader.openEntry('orchestrator/orchestrator.sqlite'),
        createWriteStream(database),
      );
      const orchestrator = await prepareStagedOrchestratorDatabase(database, {
        resourcePrefix: 'rebroid',
        uploadsDir: '/uploads',
        imageExists: () => false,
      });
      return {
        stagingDir: request.stagingDir,
        manifest,
        web: {
          schemaVersionBefore: 7,
          schemaVersionAfter: 8,
          apiTokenCount: 2,
          userCount: 3,
        },
        orchestrator,
        stagedChecksums: {
          'staged/orchestrator/orchestrator.sqlite': sha256(
            await readFile(database),
          ),
        },
      } satisfies RestoreStagingResult;
    } finally {
      reader.close();
    }
  }
}

class TestBackupFiles extends BackupFilesService {
  free: number | null = null;
  override async freeBytes() {
    return this.free ?? super.freeBytes();
  }
}

let directory: string;
let backupsDir: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-restore-preflight-'));
  backupsDir = join(directory, 'backups');
  await mkdir(backupsDir, { mode: 0o700 });
  await mkdir(join(directory, 'uploads'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

async function writeBackup(
  fileName = backupName,
  protection: 'passphrase' | 'none' = 'passphrase',
) {
  const writer = await BackupArchiveWriter.create(join(backupsDir, fileName));
  await writer.addEntry('web/web.sqlite', Buffer.from('web database'), {
    compression: 'deflate',
  });
  await writer.addEntry(
    'orchestrator/orchestrator.sqlite',
    await readFile(fixtureDatabase),
    { compression: 'deflate' },
  );
  await writer.addEntry('secrets.sealed', Buffer.from('sealed'), {
    compression: 'store',
  });
  await writer.addEntry('volumes/0.tar.zst', Buffer.alloc(volumeBytes, 1), {
    compression: 'store',
  });
  const manifest = releasedManifest({
    rebroidVersion: 'v0.8.0',
    createdAt: '2026-12-01T10:00:00.000Z',
    web: { schemaVersion: 7 },
    orchestrator: { migrations: [] },
    options: { ...DEFAULT_BACKUP_OPTIONS, includeDeviceData: true },
    secrets:
      protection === 'none'
        ? {
            entry: 'secrets.sealed',
            protection: 'none',
            contents: ['workflowKeyring'],
          }
        : {
            entry: 'secrets.sealed',
            protection: 'passphrase',
            contents: ['workflowKeyring'],
            kdf: { name: 'scrypt', N: 1024, r: 8, p: 1, salt: 'c2FsdA==' },
            cipher: 'aes-256-gcm',
          },
    entries: [...writer.entries],
    apks: [],
    volumes: [
      {
        entry: 'volumes/0.tar.zst',
        applicationId: signalId,
        applicationName: 'Signal',
        profiles: ['default'],
        sizeBytes: volumeBytes,
      },
    ],
    skippedDevices: [
      {
        applicationId: scratchId,
        name: 'Scratch',
        reason: 'running',
        message: 'Scratch was running.',
      },
    ],
  });
  await writer.addEntry('manifest.json', manifestJson(manifest), {
    compression: 'deflate',
  });
  await writer.finish();
  return manifest;
}

async function setup(
  options: {
    activeBackup?: boolean;
    admission?: 'open' | 'closed';
    expiryMs?: number;
    volumesFreeBytes?: number | null;
  } = {},
) {
  const stager = new FakeStager();
  const files = new TestBackupFiles({
    getOrThrow: () => backupsDir,
  } as never);
  const backupListeners: Array<() => Promise<void>> = [];
  const jobs = {
    active: async () =>
      options.activeBackup ? ({ id: 'job-1' } as never) : null,
    onBackupStarting: (listener: () => Promise<void>) => {
      backupListeners.push(listener);
    },
  };
  const machines = [
    {
      kind: 'android' as const,
      list: async () => [
        { id: signalId, name: 'Signal', running: true, losesFiles: false },
        {
          id: 'local-only',
          name: 'Local only',
          running: false,
          losesFiles: false,
        },
      ],
    },
    {
      kind: 'container-workspace' as const,
      list: async () => [
        { id: 'browser', name: 'Browser', running: true, losesFiles: true },
      ],
    },
  ];
  const externalDevices = {
    listExternalDevices: async () => [
      { id: 'external-pixel-8', name: 'Pixel 8' },
      { id: 'external-local', name: 'Desk phone' },
    ],
  };
  const volumes = {
    listVolumes: async () => [
      { name: signalVolume, labels: {} },
      { name: 'unrelated', labels: {} },
    ],
    volumeFilesystemFreeBytes: async () =>
      options.volumesFreeBytes === undefined
        ? 10_000_000
        : options.volumesFreeBytes,
  };
  const volumeSizes = {
    getCachedVolumeSizes: async (names: readonly string[]) =>
      names.map((volumeName) => ({
        volumeName,
        bytes: volumeName === signalVolume ? 5_000 : null,
        measuredAt: null,
        state: 'measured' as const,
        failure: null,
      })),
  };
  const service = new RestorePreflightService(
    stager,
    files,
    jobs,
    machines,
    externalDevices,
    volumes,
    volumeSizes,
    { state: options.admission ?? 'open' },
    new ConfigService({
      app: {
        backups: {
          dir: backupsDir,
          web: {
            databasePath: join(directory, 'web-data/web.sqlite'),
            deviceIconsDir: join(directory, 'web-data/device-icons'),
            mfaKeyPath: join(directory, 'web-data/mfa-encryption-key'),
          },
          workflowKeyringPath: '',
        },
        docker: { resourcePrefix: 'restored' },
        uploadsDir: join(directory, 'uploads'),
        databasePath: join(directory, 'data/orchestrator.sqlite'),
        settingsPath: join(directory, 'data/orchestrator-settings.json'),
        runtimeSnapshotsDir: join(directory, 'data/runtime-snapshots'),
      },
    }),
    { expiryMs: options.expiryMs ?? 60_000 },
  );
  await service.onModuleInit();
  const backupStarts = () =>
    Promise.all(backupListeners.map((listener) => listener()));
  return { service, stager, files, backupStarts };
}

async function settled(service: RestorePreflightService, id: string) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const view = service.get(id);
    if (view.status !== 'running') return view;
    await delay(10);
  }
  throw new Error('The preflight did not settle.');
}

const preflightDirs = async () =>
  existsSync(join(backupsDir, '.restore/preflights'))
    ? readdir(join(backupsDir, '.restore/preflights'))
    : [];

describe('RestorePreflightService', () => {
  it('reports what a running check is doing and how far it got', async () => {
    await writeBackup();
    const { service, stager } = await setup();
    let release!: () => void;
    stager.gate = new Promise((resolve) => (release = resolve));
    const reported = new Promise<void>((resolve) => {
      stager.onProgressReported = resolve;
    });

    const started = await service.start({
      fileName: backupName,
      passphrase: 'correct horse battery',
    });
    await reported;

    expect(service.get(started.id)).toMatchObject({
      status: 'running',
      progress: { phase: 'verifying', bytesVerified: 400, totalBytes: 1_000 },
    });
    release();
    const view = await settled(service, started.id);
    expect(view.status).toBe('passed');
    expect(view.progress).toBeUndefined();
  });

  it('stages the backup while everything keeps running and reports what the restore changes', async () => {
    const manifest = await writeBackup();
    const before = sha256(await readFile(join(backupsDir, backupName)));
    const { service, stager } = await setup();

    const started = await service.start({
      fileName: backupName,
      passphrase: 'correct horse battery',
      requestedBy: { userId: 'admin-1', label: 'Admin' },
    });
    expect(started).toMatchObject({ status: 'running' });
    const view = await settled(service, started.id);

    expect(stager.requests).toEqual([
      expect.objectContaining({
        archivePath: join(backupsDir, backupName),
        passphrase: 'correct horse battery',
        stagingDir: join(backupsDir, '.restore/preflights', started.id),
        actorLabel: 'Admin',
      }),
    ]);
    expect(view).toMatchObject({
      id: started.id,
      status: 'passed',
      fileName: backupName,
      expiresAt: expect.any(String),
    });
    expect(view.report).toEqual({
      backup: {
        fileName: backupName,
        createdAt: '2026-12-01T10:00:00.000Z',
        rebroidVersion: 'v0.8.0',
        options: manifest.options,
        passphraseProtected: true,
        encrypted: false,
      },
      devices: [
        { id: bankingId, name: 'Banking', dataIncluded: false },
        { id: scratchId, name: 'Scratch', dataIncluded: false },
        { id: signalId, name: 'Signal', dataIncluded: true },
      ],
      externalDevices: [{ id: 'external-pixel-8', name: 'Pixel 8' }],
      containers: [],
      counts: {
        accounts: expect.any(Number),
        workflows: expect.any(Number),
        virtualMachineHosts: expect.any(Number),
        containerTemplates: expect.any(Number),
        remoteDesktops: expect.any(Number),
      },
      onlyHere: [
        { id: 'local-only', name: 'Local only', kind: 'android' },
        { id: 'browser', name: 'Browser', kind: 'container-workspace' },
        { id: 'external-local', name: 'Desk phone', kind: 'external' },
      ],
      runningMachines: [
        { kind: 'android', id: signalId, name: 'Signal', losesFiles: false },
        {
          kind: 'container-workspace',
          id: 'browser',
          name: 'Browser',
          losesFiles: true,
        },
      ],
      space: {
        stagingBytes: manifest.entries
          .filter(({ name }) => !name.startsWith('volumes/'))
          .reduce((total, entry) => total + entry.sizeBytes, 0),
        backupsFreeBytes: expect.any(Number),
        restoredVolumeBytes: volumeBytes,
        currentDeviceDataBytes: 5_000,
        volumesFreeBytes: 10_000_000,
        uploadBytes: 0,
        uploadsFreeBytes: expect.any(Number),
        preRestoreCopyBytes: 0,
        fitsKeepingCurrentDeviceData: true,
        fitsDiscardingCurrentDeviceData: true,
      },
      warnings: {
        apiTokens: 2,
        imagesToRebuild: [
          { deviceId: bankingId, name: 'Banking', image: fixtureImage },
          { deviceId: scratchId, name: 'Scratch', image: fixtureImage },
          { deviceId: signalId, name: 'Signal', image: fixtureImage },
        ],
        skippedDevices: manifest.skippedDevices,
        reattachDevices: [{ deviceId: 'external-pixel-8', name: 'Pixel 8' }],
        egressRoutes: [],
        agentHosts: [],
        startsEmpty: [{ kind: 'android', id: bankingId, name: 'Banking' }],
      },
    });
    // The current state is unchanged: only the preflight's own staging was added.
    expect(sha256(await readFile(join(backupsDir, backupName)))).toBe(before);
    expect(
      (await readdir(backupsDir)).filter((name) => !name.startsWith('.')),
    ).toEqual([backupName]);
    expect(await preflightDirs()).toEqual([started.id]);
  });

  it('checks a backup without a passphrase and says it is unprotected', async () => {
    await writeBackup(backupName, 'none');
    const { service, stager } = await setup();

    const started = await service.start({ fileName: backupName });
    const view = await settled(service, started.id);

    expect(stager.requests).toEqual([
      expect.objectContaining({ passphrase: undefined }),
    ]);
    expect(view.status).toBe('passed');
    expect(view.report?.backup.passphraseProtected).toBe(false);
  });

  it('says when the restored device data and the copies of current data will not fit', async () => {
    await writeBackup();
    const { service } = await setup({ volumesFreeBytes: 3_000 });

    const view = await settled(
      service,
      (await service.start({ fileName: backupName, passphrase: 'p' })).id,
    );

    expect(view.report?.space).toMatchObject({
      fitsKeepingCurrentDeviceData: false,
      fitsDiscardingCurrentDeviceData: true,
    });
  });

  it.each([
    ['the staged files', 10],
    ['the migrations of the staged databases', 32 * 1024 ** 2],
  ])('fails without staging without room for %s', async (_what, free) => {
    await writeBackup();
    const { service, stager, files } = await setup();
    files.free = free;

    const view = await settled(
      service,
      (await service.start({ fileName: backupName, passphrase: 'p' })).id,
    );

    expect(view).toMatchObject({
      status: 'failed',
      error: { code: 'insufficient_space' },
    });
    expect(stager.requests).toEqual([]);
    expect(await preflightDirs()).toEqual([]);
  });

  it('reports a refused backup and removes its staging', async () => {
    await writeBackup();
    const { service, stager } = await setup();
    stager.failure = new RestoreRefusedError(
      'backup_newer',
      'This backup needs Rebroid v1.0.0.',
      { requiredVersion: 'v1.0.0' },
    );

    const view = await settled(
      service,
      (await service.start({ fileName: backupName, passphrase: 'p' })).id,
    );

    expect(view).toEqual({
      id: view.id,
      status: 'failed',
      fileName: backupName,
      error: {
        code: 'backup_newer',
        message: 'This backup needs Rebroid v1.0.0.',
        details: { requiredVersion: 'v1.0.0' },
      },
    });
    expect(await preflightDirs()).toEqual([]);
  });

  it('hides unexpected staging failures behind a generic message', async () => {
    await writeBackup();
    const { service, stager } = await setup();
    stager.failure = new Error('EACCES /secret/path');
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const view = await settled(
      service,
      (await service.start({ fileName: backupName, passphrase: 'p' })).id,
    );

    expect(view.error).toEqual({
      code: 'internal',
      message: 'The backup could not be checked. See the orchestrator log.',
    });
  });

  it('refuses a file that is not a backup in the backups directory', async () => {
    const { service } = await setup();
    await expect(
      service.start({ fileName: '../orchestrator.sqlite', passphrase: 'p' }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.start({ fileName: backupName, passphrase: 'p' }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('refuses to start while a backup runs or a restore is in progress', async () => {
    await writeBackup();
    await expect(
      (await setup({ activeBackup: true })).service.start({
        fileName: backupName,
        passphrase: 'p',
      }),
    ).rejects.toMatchObject({
      response: { code: 'backup_in_progress' },
    });
    await expect(
      (await setup({ admission: 'closed' })).service.start({
        fileName: backupName,
        passphrase: 'p',
      }),
    ).rejects.toMatchObject({
      response: { code: 'restore_in_progress' },
    });
  });

  it('discards the previous preflight when another one starts', async () => {
    await writeBackup();
    const { service } = await setup();
    const first = await settled(
      service,
      (await service.start({ fileName: backupName, passphrase: 'p' })).id,
    );

    const second = await service.start({
      fileName: backupName,
      passphrase: 'p',
    });

    expect(() => service.get(first.id)).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    await settled(service, second.id);
    expect(await preflightDirs()).toEqual([second.id]);
  });

  it('discards a running preflight when a backup starts', async () => {
    await writeBackup();
    const { service, stager, backupStarts } = await setup();
    let release!: () => void;
    stager.gate = new Promise((resolve) => (release = resolve));
    const { id } = await service.start({
      fileName: backupName,
      passphrase: 'p',
    });

    await backupStarts();
    release();

    expect(() => service.get(id)).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    expect(service.active).toBe(false);
    await delay(50);
    expect(await preflightDirs()).toEqual([]);
  });

  it('expires a passed preflight and removes its staging', async () => {
    await writeBackup();
    const { service } = await setup({ expiryMs: 50 });
    const { id } = await settled(
      service,
      (await service.start({ fileName: backupName, passphrase: 'p' })).id,
    );

    await delay(150);

    expect(() => service.get(id)).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    await expect(service.claim(id)).rejects.toMatchObject({
      response: { code: 'restore_preflight_unavailable' },
    });
    expect(await preflightDirs()).toEqual([]);
  });

  it('can be used for one restore only, and keeps its staging for it', async () => {
    await writeBackup();
    const { service } = await setup({ expiryMs: 50 });
    const { id } = await settled(
      service,
      (await service.start({ fileName: backupName, passphrase: 'p' })).id,
    );

    const claimed = await service.claim(id);

    expect(claimed).toMatchObject({
      id,
      fileName: backupName,
      stagingDir: join(backupsDir, '.restore/preflights', id),
      report: expect.objectContaining({ runningMachines: expect.any(Array) }),
    });
    await expect(service.claim(id)).rejects.toMatchObject({
      response: { code: 'restore_preflight_unavailable' },
    });
    await delay(150);
    expect(await preflightDirs()).toEqual([id]);

    await service.release(claimed);
    expect(await preflightDirs()).toEqual([]);
  });

  it('refuses to use a preflight that is still running or failed', async () => {
    await writeBackup();
    const { service, stager } = await setup();
    let release!: () => void;
    stager.gate = new Promise((resolve) => (release = resolve));
    const running = await service.start({
      fileName: backupName,
      passphrase: 'p',
    });

    await expect(service.claim(running.id)).rejects.toMatchObject({
      response: { code: 'restore_preflight_unavailable' },
    });
    stager.failure = new RestoreRefusedError('wrong_passphrase', 'Wrong.');
    release();
    const failed: RestorePreflightView = await settled(service, running.id);
    expect(failed.status).toBe('failed');
    await expect(service.claim(running.id)).rejects.toMatchObject({
      response: { code: 'restore_preflight_unavailable' },
    });
  });

  it('removes staging left by an earlier run except a pending restore', async () => {
    await mkdir(join(backupsDir, '.restore/preflights/stale'), {
      recursive: true,
    });
    await mkdir(join(backupsDir, '.restore/preflights/pending'), {
      recursive: true,
    });
    await writeFile(
      join(backupsDir, 'restore-pending.json'),
      JSON.stringify({ preflightId: 'pending' }),
    );

    await setup();

    expect(await preflightDirs()).toEqual(['pending']);
  });
});
