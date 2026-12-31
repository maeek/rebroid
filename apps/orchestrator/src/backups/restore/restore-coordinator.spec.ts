import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Readable } from 'node:stream';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import type { DockerVolumeArchivePort } from '../../docker/contracts/docker-volume-archive.port';
import { RestoreCoordinator } from './restore-coordinator';
import type { RestoreLayout } from './restore-layout';
import {
  preflightStagingDir,
  readRestoreMarker,
  readRestoreResult,
  readRestoreStaging,
  writeRestoreMarker,
  writeRestoreStaging,
} from './restore-files';
import { RestoreRefusedError } from './restore-stager.port';
import { RestoreStager } from './restore-stager';
import {
  FIXTURE_DEVICES,
  TEST_APK,
  TEST_APK_SHA,
  TEST_MFA_KEY,
  TEST_PASSPHRASE,
  TEST_WORKFLOW_KEYRING,
  WEB_RESTORE_CLI,
  writeTestBackup,
  type TestBackupOptions,
} from './testing/test-backup-archive';

const PREFIX = 'restored';
const SIGNAL_DEFAULT = 'restored-data-6b3f0d2a4c1e-default';
const SIGNAL_WORK = 'restored-data-6b3f0d2a4c1e-work';
const BANKING_DEFAULT = 'restored-data-9e7c4a102b8d-default';
const UNTRACKED_APP = 'f0f0f0f0-0000-4000-8000-000000000001';
const UNTRACKED = 'restored-data-f0f0f0f00000-default';
const BACKUP_NAME = 'rebroid-backup-20261201T100000Z.zip';
const RESTORE_TIME = new Date('2026-12-13T08:30:00.000Z');

const BUILD_FILE = '0b9c1d2e-build.context';

const collect = async (stream: Readable) => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
};

/** Docker volumes in memory. Every call is logged with what the live orchestrator database held then. */
class FakeVolumes implements DockerVolumeArchivePort {
  readonly volumes = new Map<
    string,
    { labels: Record<string, string>; content: string }
  >();
  readonly calls: string[] = [];
  failImportOf: string | null = null;
  /** The import of this volume never settles, like a process that died mid-restore. */
  hangImportOf: string | null = null;
  liveDatabaseAtFirstCall: string | null = null;
  constructor(private readonly liveDatabase: () => string) {}

  private record(call: string) {
    this.liveDatabaseAtFirstCall ??= this.liveDatabase();
    this.calls.push(call);
  }
  add(name: string, content: string, applicationId?: string) {
    this.volumes.set(name, {
      labels: applicationId
        ? {
            'com.rebroid.managed': 'true',
            'com.rebroid.application-id': applicationId,
            'com.rebroid.component': 'volume',
            'com.rebroid.resource-prefix': PREFIX,
          }
        : {},
      content,
    });
  }
  content(name: string) {
    return this.volumes.get(name)?.content;
  }
  helperAvailable() {
    return Promise.resolve(true);
  }
  exportVolume(): Promise<void> {
    throw new Error('Not used by a restore.');
  }
  async importVolume(request: { volumeName: string; source: Readable }) {
    this.record(`import ${request.volumeName}`);
    if (this.hangImportOf === request.volumeName)
      return new Promise<void>(() => {});
    const content = (await collect(request.source)).toString();
    if (this.failImportOf === request.volumeName)
      throw new Error(`Import of ${request.volumeName} failed.`);
    this.volumes.get(request.volumeName)!.content += content;
  }
  async copyVolume(request: { sourceVolume: string; targetVolume: string }) {
    this.record(`copy ${request.sourceVolume} ${request.targetVolume}`);
    this.volumes.get(request.targetVolume)!.content = this.volumes.get(
      request.sourceVolume,
    )!.content;
  }
  async emptyVolume(request: { volumeName: string }) {
    this.record(`empty ${request.volumeName}`);
    this.volumes.get(request.volumeName)!.content = '';
  }
  volumeFilesystemFreeBytes() {
    return Promise.resolve(null);
  }
  async listVolumes() {
    return [...this.volumes].map(([name, { labels }]) => ({ name, labels }));
  }
  async volumeExists(name: string) {
    return this.volumes.has(name);
  }
  runningDeviceRuntimes() {
    return Promise.resolve([]);
  }
  runningContainersSharing() {
    return Promise.resolve([]);
  }
  async createDeviceVolume(request: {
    applicationId: string;
    volumeName: string;
  }) {
    this.record(`create-device ${request.volumeName}`);
    this.add(request.volumeName, '', request.applicationId);
  }
  async createVolume(request: {
    name: string;
    component: string;
    labels?: Record<string, string>;
  }) {
    this.record(`create ${request.name}`);
    if (this.volumes.has(request.name)) throw new Error('exists');
    this.volumes.set(request.name, {
      labels: { ...request.labels, 'com.rebroid.component': request.component },
      content: '',
    });
  }
  async removeVolume(name: string) {
    this.record(`remove ${name}`);
    this.volumes.delete(name);
  }
}

describe('RestoreCoordinator', () => {
  let root: string;
  let layout: RestoreLayout;
  let volumes: FakeVolumes;

  const live = {
    webDatabase: () => join(root, 'web-data/web.sqlite'),
    orchestratorDatabase: () => join(root, 'data/orchestrator.sqlite'),
  };
  const read = (path: string) => readFile(path, 'utf8');
  const stager = () =>
    new RestoreStager(
      new ConfigService({
        app: {
          uploadsDir: join(root, 'uploads'),
          docker: { resourcePrefix: PREFIX },
          backups: { webRestoreCli: WEB_RESTORE_CLI },
        },
      }),
      {
        imageExists: () => Promise.resolve(true),
      } as Pick<
        DockerImageRuntimePort,
        'imageExists'
      > as DockerImageRuntimePort,
    );
  const coordinator = () =>
    new RestoreCoordinator({
      volumes,
      stager: stager(),
      layout,
      now: () => RESTORE_TIME,
    });
  const signal = () => new AbortController().signal;

  const backup: TestBackupOptions = {
    options: { includeDeviceData: true },
    volumes: [
      {
        applicationId: FIXTURE_DEVICES.signal,
        applicationName: 'Signal',
        profiles: ['default'],
        content: Buffer.from('backed-up signal data'),
      },
      {
        applicationId: FIXTURE_DEVICES.signal,
        applicationName: 'Signal',
        profiles: ['Work', 'work'],
        content: Buffer.from('backed-up signal work data'),
      },
      {
        applicationId: FIXTURE_DEVICES.banking,
        applicationName: 'Banking',
        profiles: ['default'],
        content: Buffer.from('backed-up banking data'),
      },
    ],
    apks: [TEST_APK],
  };

  /** What the current format holds beside the state: nothing from devices. */
  const uploads: TestBackupOptions = {
    apks: [TEST_APK],
    buildFiles: { [BUILD_FILE]: Buffer.from('uploaded build file') },
  };

  /** A passed preflight and the marker the console writes. */
  const schedule = async (
    options: TestBackupOptions = backup,
    keepCurrentDeviceData = true,
  ) => {
    await writeTestBackup(join(layout.backupsDir, BACKUP_NAME), options);
    await stager().stage({
      archivePath: join(layout.backupsDir, BACKUP_NAME),
      passphrase: TEST_PASSPHRASE,
      stagingDir: preflightStagingDir(layout.backupsDir, 'preflight-1'),
      signal: signal(),
    });
    await writeRestoreMarker(layout.backupsDir, {
      preflightId: 'preflight-1',
      fileName: BACKUP_NAME,
      keepCurrentDeviceData,
      entryPoint: 'console',
      requestedBy: { userId: 'admin-1', label: 'Admin' },
      requestedAt: '2026-12-13T08:29:00.000Z',
    });
  };

  const expectCurrentStateUntouched = async () => {
    expect(await read(live.webDatabase())).toBe('current web database');
    expect(await read(`${live.webDatabase()}-wal`)).toBe('current web wal');
    expect(await read(join(root, 'web-data/device-icons/old.png'))).toBe(
      'old icon',
    );
    expect(await read(join(root, 'web-data/mfa-encryption-key'))).toBe(
      'current mfa key',
    );
    expect(await read(live.orchestratorDatabase())).toBe(
      'current orchestrator database',
    );
    expect(await read(join(root, 'data/orchestrator-settings.json'))).toBe(
      '{"current":true}',
    );
    expect(await read(join(root, 'data/runtime-snapshots/old.json'))).toBe(
      'old snapshot',
    );
    expect(await read(join(root, 'workflow-secrets/input-keys'))).toBe(
      'current keyring',
    );
    expect(existsSync(join(root, `uploads/apks/${TEST_APK_SHA}.apk`))).toBe(
      false,
    );
    expect(
      (await readdir(layout.backupsDir)).filter((name) =>
        name.startsWith('pre-restore-'),
      ),
    ).toEqual([]);
    expect(volumes.content(SIGNAL_DEFAULT)).toBe('current signal data');
    expect(volumes.content(UNTRACKED)).toBe('untracked data');
    expect([...volumes.volumes.keys()].sort()).toEqual(
      [SIGNAL_DEFAULT, UNTRACKED].sort(),
    );
  };

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'rebroid-restore-coordinator-'));
    layout = {
      backupsDir: join(root, 'backups'),
      resourcePrefix: PREFIX,
      uploadsDir: join(root, 'uploads'),
      web: {
        databasePath: live.webDatabase(),
        deviceIconsDir: join(root, 'web-data/device-icons'),
        mfaKeyPath: join(root, 'web-data/mfa-encryption-key'),
        owner: null,
      },
      orchestrator: {
        databasePath: live.orchestratorDatabase(),
        settingsPath: join(root, 'data/orchestrator-settings.json'),
        runtimeSnapshotsDir: join(root, 'data/runtime-snapshots'),
      },
      workflowKeyringPath: join(root, 'workflow-secrets/input-keys'),
      operatorKeyringPath: null,
      externalAdbKeysDir: null,
    };
    for (const dir of [
      'backups',
      'web-data/device-icons',
      'data/runtime-snapshots',
      'workflow-secrets',
      'uploads/apks',
    ])
      await mkdir(join(root, dir), { recursive: true });
    await writeFile(live.webDatabase(), 'current web database');
    await writeFile(`${live.webDatabase()}-wal`, 'current web wal');
    await writeFile(join(root, 'web-data/device-icons/old.png'), 'old icon');
    await writeFile(
      join(root, 'web-data/mfa-encryption-key'),
      'current mfa key',
    );
    await writeFile(
      live.orchestratorDatabase(),
      'current orchestrator database',
    );
    await writeFile(
      join(root, 'data/orchestrator-settings.json'),
      '{"current":true}',
    );
    await writeFile(
      join(root, 'data/runtime-snapshots/old.json'),
      'old snapshot',
    );
    await writeFile(
      join(root, 'workflow-secrets/input-keys'),
      'current keyring',
    );
    volumes = new FakeVolumes(() => {
      try {
        const db = new DatabaseSync(live.orchestratorDatabase(), {
          readOnly: true,
        });
        try {
          db.prepare('SELECT 1 FROM android_devices').all();
          return 'restored';
        } finally {
          db.close();
        }
      } catch {
        return 'current';
      }
    });
    volumes.add(SIGNAL_DEFAULT, 'current signal data', FIXTURE_DEVICES.signal);
    volumes.add(UNTRACKED, 'untracked data', UNTRACKED_APP);
    delete process.env.MFA_ENCRYPTION_KEY;
  });

  afterEach(async () => {
    delete process.env.MFA_ENCRYPTION_KEY;
    await rm(root, { recursive: true, force: true });
  });

  it('does nothing without a pending marker', async () => {
    expect(await coordinator().applyPending(signal())).toBeNull();
    await expectCurrentStateUntouched();
  });

  it('applies a pending restore: state aside, staged files in, volumes and APKs restored', async () => {
    await schedule();

    const result = await coordinator().applyPending(signal());

    expect(result).toEqual(
      expect.objectContaining({
        status: 'succeeded',
        entryPoint: 'console',
        requestedBy: { userId: 'admin-1', label: 'Admin' },
        backup: {
          fileName: BACKUP_NAME,
          createdAt: '2026-12-01T10:00:00.000Z',
          rebroidVersion: 'v0.8.0',
        },
        preRestoreFolder: 'pre-restore-20261213T083000Z',
        preRestoreVolumes: [`${SIGNAL_DEFAULT}-pre-restore-20261213T083000Z`],
        deviceDataRollbackAvailable: true,
        warnings: {
          apiTokens: 2,
          skippedDevices: [],
          imagesToRebuild: [],
          reattachDevices: [
            expect.objectContaining({ deviceId: expect.any(String) }),
          ],
          egressRoutes: [],
          agentHosts: [],
          untrackedVolumes: [UNTRACKED],
          startsEmpty: [],
        },
      }),
    );
    expect(await readRestoreResult(layout.backupsDir)).toEqual(result);
    expect(await readRestoreMarker(layout.backupsDir)).toBeNull();
    expect(
      existsSync(preflightStagingDir(layout.backupsDir, 'preflight-1')),
    ).toBe(false);

    // The replaced state is kept in the dated folder.
    const aside = join(layout.backupsDir, 'pre-restore-20261213T083000Z');
    expect(await read(join(aside, 'web/web.sqlite'))).toBe(
      'current web database',
    );
    expect(await read(join(aside, 'web/web.sqlite-wal'))).toBe(
      'current web wal',
    );
    expect(await read(join(aside, 'web/device-icons/old.png'))).toBe(
      'old icon',
    );
    expect(await read(join(aside, 'orchestrator/orchestrator.sqlite'))).toBe(
      'current orchestrator database',
    );
    expect(await read(join(aside, 'secrets/workflow-input-keys'))).toBe(
      'current keyring',
    );

    // The staged files replace it.
    expect(existsSync(`${live.webDatabase()}-wal`)).toBe(false);
    expect(await readdir(layout.web.deviceIconsDir)).toEqual(['signal.png']);
    expect(await read(layout.web.mfaKeyPath)).toBe(TEST_MFA_KEY);
    expect(await read(layout.workflowKeyringPath!)).toBe(TEST_WORKFLOW_KEYRING);
    expect(await read(layout.orchestrator.settingsPath)).toBe(
      '{"restored":true}\n',
    );
    expect(
      await read(
        join(layout.orchestrator.runtimeSnapshotsDir, 'signal/state.json'),
      ),
    ).toBe('{"snapshot":"restored"}');
    const web = new DatabaseSync(live.webDatabase(), { readOnly: true });
    expect(
      web
        .prepare(
          "SELECT count(*) AS n FROM audit_events WHERE action = 'backup.restored'",
        )
        .get(),
    ).toEqual({ n: 1 });
    web.close();

    // Volumes under the current prefix; the colliding one copied aside first.
    expect(volumes.liveDatabaseAtFirstCall).toBe('restored');
    expect(volumes.calls).toEqual([
      `create ${SIGNAL_DEFAULT}-pre-restore-20261213T083000Z`,
      `copy ${SIGNAL_DEFAULT} ${SIGNAL_DEFAULT}-pre-restore-20261213T083000Z`,
      `empty ${SIGNAL_DEFAULT}`,
      `import ${SIGNAL_DEFAULT}`,
      `create-device ${SIGNAL_WORK}`,
      `import ${SIGNAL_WORK}`,
      `create-device ${BANKING_DEFAULT}`,
      `import ${BANKING_DEFAULT}`,
    ]);
    expect(volumes.content(SIGNAL_DEFAULT)).toBe('backed-up signal data');
    expect(volumes.content(SIGNAL_WORK)).toBe('backed-up signal work data');
    expect(volumes.content(BANKING_DEFAULT)).toBe('backed-up banking data');
    expect(
      volumes.content(`${SIGNAL_DEFAULT}-pre-restore-20261213T083000Z`),
    ).toBe('current signal data');
    expect(volumes.content(UNTRACKED)).toBe('untracked data');

    const orchestrator = new DatabaseSync(live.orchestratorDatabase(), {
      readOnly: true,
    });
    expect(
      orchestrator
        .prepare('SELECT id, volumeName FROM android_devices ORDER BY id')
        .all()
        .map((row) => ({ ...row })),
    ).toEqual([
      { id: FIXTURE_DEVICES.signal, volumeName: SIGNAL_DEFAULT },
      { id: FIXTURE_DEVICES.banking, volumeName: BANKING_DEFAULT },
      {
        id: FIXTURE_DEVICES.scratch,
        volumeName: 'restored-data-c41d5e6f7a8b-default',
      },
    ]);
    orchestrator.close();

    expect(
      await readFile(join(layout.uploadsDir, `apks/${TEST_APK_SHA}.apk`)),
    ).toEqual(TEST_APK);
  });

  it.each([
    ['an encrypted', TEST_PASSPHRASE],
    ['a readable', null],
  ])(
    'restores uploaded files of %s backup without asking for the passphrase again',
    async (_kind, passphrase) => {
      await schedule({ ...uploads, passphrase });

      const result = await coordinator().applyPending(signal());

      expect(result).toMatchObject({ status: 'succeeded' });
      expect(
        await readFile(join(layout.uploadsDir, `apks/${TEST_APK_SHA}.apk`)),
      ).toEqual(TEST_APK);
      expect(
        await read(join(layout.uploadsDir, 'image-build-context', BUILD_FILE)),
      ).toBe('uploaded build file');
      expect(volumes.calls).toEqual([]);
    },
  );

  it('takes back the uploaded files it added when a later one fails, and no file that was here', async () => {
    const directory = join(layout.uploadsDir, 'image-build-context');
    await mkdir(directory);
    await writeFile(join(directory, 'here.context'), 'was here');
    // The second file cannot replace a directory of its name.
    await mkdir(join(directory, 'second.context/in-the-way'), {
      recursive: true,
    });
    await schedule({
      apks: [TEST_APK],
      buildFiles: {
        'first.context': Buffer.from('first'),
        'second.context': Buffer.from('second'),
      },
    });

    const result = await coordinator().applyPending(signal());

    expect(result).toMatchObject({ status: 'rolled_back' });
    expect((await readdir(directory)).sort()).toEqual([
      'here.context',
      'second.context',
    ]);
    await expectCurrentStateUntouched();
  });

  it('knows the saved files of restored containers, and names machines without any', async () => {
    const home = 'restored-workspace-home-kept';
    for (const name of [home, `${PREFIX}-workspace-temp-temporary`])
      volumes.volumes.set(name, {
        labels: {
          'com.rebroid.managed': 'true',
          'com.rebroid.component': 'volume',
          'com.rebroid.resource-prefix': PREFIX,
        },
        content: 'saved files',
      });
    volumes.volumes.delete(SIGNAL_DEFAULT);
    volumes.volumes.delete(SIGNAL_WORK);
    await schedule({});
    const stagingDir = preflightStagingDir(layout.backupsDir, 'preflight-1');
    const record = (await readRestoreStaging(stagingDir))!;
    record.orchestrator.workspaces.push(
      { id: 'kept', name: 'Kept', homeVolume: home },
      { id: 'lost', name: 'Lost', homeVolume: 'restored-workspace-home-lost' },
      { id: 'temporary', name: 'Temporary', homeVolume: null },
    );
    await writeRestoreStaging(record);

    const result = await coordinator().applyPending(signal());

    expect(result?.status).toBe('succeeded');
    expect(result?.warnings.untrackedVolumes).toEqual([UNTRACKED]);
    expect(result?.warnings.startsEmpty).toEqual([
      { kind: 'android', id: FIXTURE_DEVICES.banking, name: 'Banking' },
      { kind: 'android', id: FIXTURE_DEVICES.signal, name: 'Signal' },
      { kind: 'container-workspace', id: 'lost', name: 'Lost' },
    ]);
    expect(volumes.content(home)).toBe('saved files');
  });

  it('lists device volumes the restored database does not use, even of a device it tracks', async () => {
    const legacy = 'restored-data-signal-6b3f0d2a';
    volumes.add(legacy, 'legacy signal data', FIXTURE_DEVICES.signal);
    volumes.volumes.set('restored-pre-restore-copy', {
      labels: { 'com.rebroid.component': 'pre-restore' },
      content: '',
    });
    await schedule();

    const result = await coordinator().applyPending(signal());

    expect(result?.warnings.untrackedVolumes).toEqual(
      [UNTRACKED, legacy].sort(),
    );
    expect(volumes.content(legacy)).toBe('legacy signal data');
  });

  it('empties colliding volumes without a copy when current device data is not kept', async () => {
    await schedule(backup, false);

    const result = await coordinator().applyPending(signal());

    expect(result).toEqual(
      expect.objectContaining({
        status: 'succeeded',
        preRestoreVolumes: [],
        deviceDataRollbackAvailable: false,
      }),
    );
    expect(volumes.calls.slice(0, 2)).toEqual([
      `empty ${SIGNAL_DEFAULT}`,
      `import ${SIGNAL_DEFAULT}`,
    ]);
    expect(volumes.content(SIGNAL_DEFAULT)).toBe('backed-up signal data');
  });

  it('rolls back files, created volumes and copied volumes when a step after the swap fails', async () => {
    await schedule();
    volumes.failImportOf = BANKING_DEFAULT;

    const result = await coordinator().applyPending(signal());

    expect(result).toEqual(
      expect.objectContaining({
        status: 'rolled_back',
        preRestoreFolder: null,
        preRestoreVolumes: [],
        error: expect.stringContaining(`Import of ${BANKING_DEFAULT} failed.`),
      }),
    );
    expect(await readRestoreResult(layout.backupsDir)).toEqual(result);
    expect(await readRestoreMarker(layout.backupsDir)).toBeNull();
    await expectCurrentStateUntouched();
    expect(volumes.calls.slice(-6)).toEqual([
      `import ${BANKING_DEFAULT}`,
      `remove ${BANKING_DEFAULT}`,
      `remove ${SIGNAL_WORK}`,
      `empty ${SIGNAL_DEFAULT}`,
      `copy ${SIGNAL_DEFAULT}-pre-restore-20261213T083000Z ${SIGNAL_DEFAULT}`,
      `remove ${SIGNAL_DEFAULT}-pre-restore-20261213T083000Z`,
    ]);
  });

  /** Starts a restore that never finishes, then forgets it, as a process that died would. */
  const crashDuringImportOf = async (
    volumeName: string,
    start: (crashing: RestoreCoordinator) => Promise<unknown>,
  ) => {
    volumes.hangImportOf = volumeName;
    void start(coordinator());
    const deadline = Date.now() + 10_000;
    while (!volumes.calls.includes(`import ${volumeName}`)) {
      if (Date.now() > deadline)
        throw new Error('The restore never got there.');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    volumes.hangImportOf = null;
  };

  it('rolls back a restore that was interrupted after it changed state, on the next run', async () => {
    await schedule();
    await crashDuringImportOf(BANKING_DEFAULT, (crashing) =>
      crashing.applyPending(signal()),
    );
    expect(await read(layout.web.mfaKeyPath)).toBe(TEST_MFA_KEY);

    const result = await coordinator().applyPending(signal());

    expect(result).toEqual(
      expect.objectContaining({
        status: 'rolled_back',
        entryPoint: 'console',
        requestedBy: { userId: 'admin-1', label: 'Admin' },
        backup: expect.objectContaining({ fileName: BACKUP_NAME }),
        preRestoreFolder: null,
        deviceDataRollbackAvailable: true,
        error: expect.stringContaining('interrupted'),
      }),
    );
    expect(await readRestoreResult(layout.backupsDir)).toEqual(result);
    expect(await readRestoreMarker(layout.backupsDir)).toBeNull();
    expect(existsSync(join(layout.backupsDir, 'restore-journal.json'))).toBe(
      false,
    );
    expect(
      existsSync(preflightStagingDir(layout.backupsDir, 'preflight-1')),
    ).toBe(false);
    await expectCurrentStateUntouched();
  });

  it('rolls back an interrupted command-line restore on the next run', async () => {
    await writeTestBackup(join(layout.backupsDir, BACKUP_NAME), backup);
    const request = {
      archivePath: join(layout.backupsDir, BACKUP_NAME),
      passphrase: TEST_PASSPHRASE,
      keepCurrentDeviceData: true,
      signal: signal(),
    };
    await crashDuringImportOf(SIGNAL_WORK, (crashing) =>
      crashing.restoreFile(request),
    );

    const result = await coordinator().restoreFile(request);

    expect(result).toEqual(
      expect.objectContaining({
        status: 'rolled_back',
        entryPoint: 'cli',
        error: expect.stringContaining('interrupted'),
      }),
    );
    await rm(join(layout.backupsDir, BACKUP_NAME));
    await expectCurrentStateUntouched();
    expect(await readdir(join(layout.backupsDir, '.restore'))).toEqual([]);
  });

  it('changes nothing when the staged files changed since the preflight', async () => {
    await schedule();
    await writeFile(
      join(
        preflightStagingDir(layout.backupsDir, 'preflight-1'),
        'staged/web/mfa-encryption-key',
      ),
      'tampered',
    );

    const result = await coordinator().applyPending(signal());

    expect(result).toEqual(
      expect.objectContaining({
        status: 'failed',
        preRestoreFolder: null,
        error: expect.stringContaining('Nothing was changed.'),
      }),
    );
    expect(await readRestoreResult(layout.backupsDir)).toEqual(result);
    expect(await readRestoreMarker(layout.backupsDir)).toBeNull();
    expect(volumes.calls).toEqual([]);
    await expectCurrentStateUntouched();
  });

  it('changes nothing when the backup file changed since the preflight', async () => {
    await schedule();
    await rm(join(layout.backupsDir, BACKUP_NAME));
    await writeTestBackup(join(layout.backupsDir, BACKUP_NAME), {
      ...backup,
      apks: [],
    });

    const result = await coordinator().applyPending(signal());

    expect(result?.status).toBe('failed');
    expect(volumes.calls).toEqual([]);
    await expectCurrentStateUntouched();
  });

  it('refuses when the host set its own keys in the environment after the preflight', async () => {
    await schedule();
    process.env.MFA_ENCRYPTION_KEY = 'managed-by-the-operator';

    const result = await coordinator().applyPending(signal());

    expect(result).toEqual(
      expect.objectContaining({
        status: 'failed',
        error: expect.stringContaining('MFA_ENCRYPTION_KEY'),
      }),
    );
    expect(await readRestoreMarker(layout.backupsDir)).toBeNull();
    await expectCurrentStateUntouched();
  });

  it("leaves an operator's keyring file in place when it holds the backup's keys", async () => {
    const operatorFile = join(root, 'operator-keyring');
    const content = `${'cd'.repeat(32)},${TEST_WORKFLOW_KEYRING.toUpperCase()}\n`;
    await writeFile(operatorFile, content);
    layout = {
      ...layout,
      workflowKeyringPath: null,
      operatorKeyringPath: operatorFile,
    };
    await schedule();

    const result = await coordinator().applyPending(signal());

    expect(result?.status).toBe('succeeded');
    expect(await read(operatorFile)).toBe(content);
    expect(await read(join(root, 'workflow-secrets/input-keys'))).toBe(
      'current keyring',
    );
  });

  it("changes nothing when an operator's keyring file changed after the preflight", async () => {
    const operatorFile = join(root, 'operator-keyring');
    await writeFile(operatorFile, 'cd'.repeat(32));
    layout = {
      ...layout,
      workflowKeyringPath: null,
      operatorKeyringPath: operatorFile,
    };
    await schedule();

    const result = await coordinator().applyPending(signal());

    expect(result).toMatchObject({
      status: 'failed',
      error: expect.stringContaining(operatorFile),
    });
    await expectCurrentStateUntouched();
  });

  it('records a failure for an unreadable restore request and removes it', async () => {
    await writeFile(
      join(layout.backupsDir, 'restore-pending.json'),
      '{"preflightId":"../../etc","entryPoint":"setup"}',
    );

    const result = await coordinator().applyPending(signal());

    expect(result?.status).toBe('failed');
    expect(result?.entryPoint).toBe('setup');
    expect(await readRestoreMarker(layout.backupsDir)).toBeNull();
    await expectCurrentStateUntouched();
  });

  it('restores a backup file from the command line', async () => {
    await writeTestBackup(join(layout.backupsDir, BACKUP_NAME), backup);

    const result = await coordinator().restoreFile({
      archivePath: join(layout.backupsDir, BACKUP_NAME),
      passphrase: TEST_PASSPHRASE,
      keepCurrentDeviceData: true,
      signal: signal(),
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: 'succeeded',
        entryPoint: 'cli',
        requestedBy: null,
      }),
    );
    expect(await read(layout.web.mfaKeyPath)).toBe(TEST_MFA_KEY);
    expect(volumes.content(SIGNAL_DEFAULT)).toBe('backed-up signal data');
    expect(await readdir(join(layout.backupsDir, '.restore'))).toEqual([]);
  });

  it('refuses a command-line restore with the wrong passphrase and changes nothing', async () => {
    await writeTestBackup(join(layout.backupsDir, BACKUP_NAME), backup);

    const error = await coordinator()
      .restoreFile({
        archivePath: join(layout.backupsDir, BACKUP_NAME),
        passphrase: 'not the passphrase',
        keepCurrentDeviceData: true,
        signal: signal(),
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RestoreRefusedError);
    expect((error as RestoreRefusedError).code).toBe('wrong_passphrase');
    expect(await readRestoreResult(layout.backupsDir)).toBeNull();
    await expectCurrentStateUntouched();
  });

  it('replaces the external ADB key only when the backup has one, and gives web files to web', async () => {
    const keysDir = join(root, 'external-adb-keys');
    await mkdir(keysDir);
    await writeFile(join(keysDir, 'adbkey'), 'current private key');
    await writeFile(join(keysDir, 'stale'), 'current extra file');
    const owner = { uid: process.getuid!(), gid: process.getgid!() };
    layout = {
      ...layout,
      externalAdbKeysDir: keysDir,
      web: { ...layout.web, owner },
    };
    await schedule({
      ...backup,
      secrets: {
        workflowKeyring: TEST_WORKFLOW_KEYRING,
        mfaKey: TEST_MFA_KEY,
        externalAdbKey: [
          {
            name: 'adbkey',
            contentBase64: Buffer.from('restored private key').toString(
              'base64',
            ),
            mode: 0o600,
          },
        ],
      },
    });

    const result = await coordinator().applyPending(signal());

    expect(result?.status).toBe('succeeded');
    expect(await readdir(keysDir)).toEqual(['adbkey']);
    expect(await read(join(keysDir, 'adbkey'))).toBe('restored private key');
    const aside = join(
      layout.backupsDir,
      'pre-restore-20261213T083000Z/secrets/external-adb-keys',
    );
    expect((await readdir(aside)).sort()).toEqual(['adbkey', 'stale']);
  });
});
