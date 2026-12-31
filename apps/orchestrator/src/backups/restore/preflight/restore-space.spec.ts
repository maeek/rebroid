import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RestoreLayout } from '../restore-layout';
import {
  measureReplacedStateSpace,
  stagedEntryBytes,
  stagingSpaceNeeded,
} from './restore-space';

describe('staging space', () => {
  const entries = [
    { name: 'web/web.sqlite', sizeBytes: 1_000 },
    { name: 'orchestrator/runtime-snapshots/a.jpg', sizeBytes: 200 },
    { name: 'secrets.sealed', sizeBytes: 30 },
    { name: 'apks/a.apk', sizeBytes: 5_000 },
    { name: 'volumes/0.tar.zst', sizeBytes: 9_000 },
  ].map((entry) => ({ ...entry, compression: 'store' as const, sha256: '' }));

  it('counts what is staged, not the APKs and volumes that stay in the archive', () => {
    expect(stagedEntryBytes({ entries })).toBe(1_230);
  });

  it('asks for room to migrate the staged databases', () => {
    expect(stagingSpaceNeeded({ entries })).toBe(2 * 1_230 + 64 * 1024 ** 2);
  });
});

describe('measureReplacedStateSpace', () => {
  let root: string;
  let layout: RestoreLayout;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'rebroid-restore-space-'));
    layout = {
      backupsDir: join(root, 'backups'),
      resourcePrefix: 'rebroid',
      uploadsDir: join(root, 'uploads'),
      web: {
        databasePath: join(root, 'web-data/web.sqlite'),
        deviceIconsDir: join(root, 'web-data/device-icons'),
        mfaKeyPath: join(root, 'web-data/mfa-encryption-key'),
        owner: null,
      },
      orchestrator: {
        databasePath: join(root, 'data/orchestrator.sqlite'),
        settingsPath: join(root, 'data/orchestrator-settings.json'),
        runtimeSnapshotsDir: join(root, 'data/runtime-snapshots'),
      },
      workflowKeyringPath: null,
      operatorKeyringPath: null,
      externalAdbKeysDir: null,
    };
    for (const dir of ['backups', 'uploads', 'web-data/device-icons', 'data'])
      await mkdir(join(root, dir), { recursive: true });
    await writeFile(layout.web.databasePath, Buffer.alloc(100));
    await writeFile(`${layout.web.databasePath}-wal`, Buffer.alloc(20));
    await writeFile(join(layout.web.deviceIconsDir, 'a.png'), Buffer.alloc(5));
    await writeFile(layout.web.mfaKeyPath, Buffer.alloc(3));
    await writeFile(layout.orchestrator.databasePath, Buffer.alloc(1_000));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  /** Pretends web-data and uploads sit on other filesystems than the backups directory. */
  const filesystemOf = async (path: string) => {
    if (path.startsWith(join(root, 'web-data'))) return 2;
    if (path.startsWith(join(root, 'uploads'))) return 3;
    return 1;
  };

  it('counts the current files a restore copies into the backups directory from other filesystems', async () => {
    await expect(
      measureReplacedStateSpace(layout, { filesystemOf }),
    ).resolves.toEqual({
      preRestoreCopyBytes: 128,
      uploadsShareBackupsFilesystem: false,
    });
  });

  it('counts the key files and SQLite side files of a host that has them', async () => {
    layout.workflowKeyringPath = join(root, 'keys/workflow-input-keys');
    layout.externalAdbKeysDir = join(root, 'keys/adb');
    await mkdir(layout.externalAdbKeysDir, { recursive: true });
    await writeFile(layout.workflowKeyringPath, Buffer.alloc(7));
    await writeFile(join(layout.externalAdbKeysDir, 'adbkey'), Buffer.alloc(9));
    await writeFile(
      `${layout.orchestrator.databasePath}-shm`,
      Buffer.alloc(40),
    );

    await expect(
      measureReplacedStateSpace(layout, {
        filesystemOf: async (path) => (path === layout.backupsDir ? 1 : 2),
      }),
    ).resolves.toMatchObject({ preRestoreCopyBytes: 128 + 1_000 + 40 + 16 });
  });

  it('counts nothing when the current state is moved within one filesystem', async () => {
    await expect(measureReplacedStateSpace(layout)).resolves.toEqual({
      preRestoreCopyBytes: 0,
      uploadsShareBackupsFilesystem: true,
    });
  });
});
