import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { ConfigService } from '@nestjs/config';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import { BackupArchiveReader } from '../archive/backup-archive-reader';
import { RestoreStager } from './restore-stager';
import {
  TEST_APK,
  TEST_APK_SHA,
  TEST_MFA_KEY,
  TEST_PASSPHRASE,
  TEST_WORKFLOW_KEYRING,
  bundledWebRestoreCli,
  writeTestBackup,
} from './testing/test-backup-archive';

/** The sample that runs web's restore command as a process of its own, as a deployment does. */
const SAMPLE_WITH_PROCESS = 'format-3-encrypted.zip';
const command = vi.hoisted(() => ({ isProcess: false }));
vi.mock('node:child_process', async (importOriginal) => {
  const { execFile } =
    await importOriginal<typeof import('node:child_process')>();
  const { execFileInProcess } =
    await import('./testing/in-process-restore-cli.js');
  return {
    execFile: (...args: Parameters<typeof execFileInProcess>) =>
      (command.isProcess ? execFile : execFileInProcess)(...args),
  };
});

const samples = join(__dirname, '../../../test/fixtures/backups');
const buildFile = {
  '0b9c1d2e-0000-4000-8000-000000000001.context': Buffer.from('build file'),
};

const definition = {
  'virtual-machines/lab-1/machines/web-1.xml': '<domain/>',
};

/**
 * One backup of every format a release has written, kept as it was written.
 * Never write a sample again: a reader that no longer opens it no longer opens
 * the backups that people have. `REBROID_WRITE_BACKUP_SAMPLES=1` adds the
 * samples of a new format, and refuses to replace one.
 */
const expected: Record<
  string,
  {
    formatVersion: number;
    passphrase: string | null;
    encrypted: boolean;
    volumes: number;
    buildFiles: number;
    definitions: number;
  }
> = {
  'format-1.zip': {
    formatVersion: 1,
    passphrase: TEST_PASSPHRASE,
    encrypted: false,
    volumes: 1,
    buildFiles: 0,
    definitions: 0,
  },
  'format-2.zip': {
    formatVersion: 2,
    passphrase: null,
    encrypted: false,
    volumes: 1,
    buildFiles: 0,
    definitions: 0,
  },
  'format-3.zip': {
    formatVersion: 3,
    passphrase: null,
    encrypted: false,
    volumes: 0,
    buildFiles: 1,
    definitions: 1,
  },
  'format-3-encrypted.zip': {
    formatVersion: 3,
    passphrase: TEST_PASSPHRASE,
    encrypted: true,
    volumes: 0,
    buildFiles: 1,
    definitions: 1,
  },
};

const digest = (content: Buffer) =>
  createHash('sha256').update(content).digest('hex');

describe('backups of every released format', () => {
  let directory: string;
  let webRestoreCli: string;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-backup-samples-'));
    webRestoreCli = await bundledWebRestoreCli();
    if (process.env.REBROID_WRITE_BACKUP_SAMPLES !== '1') return;
    for (const [name, passphrase] of [
      ['format-3.zip', null],
      ['format-3-encrypted.zip', TEST_PASSPHRASE],
    ] as const)
      if (!existsSync(join(samples, name)))
        await writeTestBackup(join(samples, name), {
          apks: [TEST_APK],
          buildFiles: buildFile,
          definitions: definition,
          passphrase,
        });
  });

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('has a sample of the format that new backups have', async () => {
    expect((await readdir(samples)).sort()).toEqual(
      Object.keys(expected).sort(),
    );
    const path = join(directory, 'new.zip');
    for (const passphrase of [null, TEST_PASSPHRASE]) {
      const { formatVersion, encrypted } = await writeTestBackup(path, {
        passphrase,
      });
      await rm(path);
      expect(Object.values(expected)).toContainEqual(
        expect.objectContaining({ formatVersion, encrypted }),
      );
    }
  });

  it.each(Object.entries(expected))(
    'reads and stages %s',
    async (name, sample) => {
      command.isProcess = name === SAMPLE_WITH_PROCESS;
      const path = join(samples, name);
      const passphrase = sample.passphrase ?? undefined;
      const stagingDir = join(directory, name);

      const { manifest } = await new RestoreStager(
        new ConfigService({
          app: {
            uploadsDir: '/app/uploads',
            docker: { resourcePrefix: 'restored' },
            backups: { webRestoreCli },
          },
        }),
        {
          imageExists: () => Promise.resolve(true),
        } as Pick<
          DockerImageRuntimePort,
          'imageExists'
        > as DockerImageRuntimePort,
      ).stage({
        archivePath: path,
        passphrase,
        stagingDir,
        signal: new AbortController().signal,
      });

      expect(manifest).toMatchObject({
        formatVersion: sample.formatVersion,
        encrypted: sample.encrypted,
        secrets: { contents: ['workflowKeyring', 'mfaKey'] },
        apks: [{ sha256: TEST_APK_SHA }],
      });
      expect(manifest.volumes).toHaveLength(sample.volumes);
      expect(manifest.buildFiles).toHaveLength(sample.buildFiles);
      expect(manifest.definitions.files).toHaveLength(sample.definitions);
      const staged = (file: string) =>
        readFile(join(stagingDir, 'staged', file), 'utf8');
      expect(await staged('web/mfa-encryption-key')).toBe(TEST_MFA_KEY);
      expect(await staged('secrets/workflow-input-keys')).toBe(
        TEST_WORKFLOW_KEYRING,
      );

      const reader = await BackupArchiveReader.open(path);
      try {
        await reader.unlock({ passphrase });
        for (const { name: entry, sha256 } of manifest.entries)
          expect(digest(await buffer(await reader.openEntry(entry)))).toBe(
            sha256,
          );
      } finally {
        reader.close();
      }
    },
  );
});
