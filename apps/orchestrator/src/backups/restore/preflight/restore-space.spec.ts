import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RestoreLayout } from '../restore-coordinator';
import { measureReplacedStateSpace } from './restore-space';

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

  it('counts nothing when the current state is moved within one filesystem', async () => {
    await expect(measureReplacedStateSpace(layout)).resolves.toEqual({
      preRestoreCopyBytes: 0,
      uploadsShareBackupsFilesystem: true,
    });
  });
});
