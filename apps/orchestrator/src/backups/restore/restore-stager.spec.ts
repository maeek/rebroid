import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import { RestoreRefusedError } from './restore-stager.port';
import { RestoreStager } from './restore-stager';
import {
  FIXTURE_DEVICES,
  TEST_MFA_KEY,
  TEST_PASSPHRASE,
  TEST_WORKFLOW_KEYRING,
  WEB_RESTORE_CLI,
  writeTestBackup,
  type TestBackupOptions,
} from './testing/test-backup-archive';

const testVolume = {
  applicationId: FIXTURE_DEVICES.banking,
  applicationName: 'Banking',
  profiles: ['default'],
  content: Buffer.alloc(256 * 1024, 7),
};

const sha256 = async (path: string) =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex');

describe('RestoreStager', () => {
  let directory: string;
  let archivePath: string;
  let stagingDir: string;
  let keyring: { operatorKeyring: boolean; workflowKeyringPath: string };
  const missingImages = new Set<string>();
  const images = {
    imageExists: (image: string) => Promise.resolve(!missingImages.has(image)),
  } as Pick<DockerImageRuntimePort, 'imageExists'> as DockerImageRuntimePort;
  const stager = () =>
    new RestoreStager(
      new ConfigService({
        app: {
          uploadsDir: '/app/uploads',
          docker: { resourcePrefix: 'restored' },
          backups: { webRestoreCli: WEB_RESTORE_CLI, ...keyring },
        },
      }),
      images,
    );
  const stage = async (
    backup: TestBackupOptions = {},
    request: { passphrase?: string | null } = {},
  ) => {
    // The writer refuses to replace the archive of an earlier attempt.
    await rm(archivePath, { force: true });
    await writeTestBackup(archivePath, backup);
    return stager().stage({
      archivePath,
      passphrase:
        request.passphrase === null
          ? undefined
          : (request.passphrase ?? TEST_PASSPHRASE),
      stagingDir,
      signal: new AbortController().signal,
    });
  };
  const refusal = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(RestoreRefusedError);
    return error as RestoreRefusedError;
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-restore-stager-'));
    archivePath = join(directory, 'rebroid-backup-20261201T100000Z.zip');
    stagingDir = join(directory, 'staging');
    missingImages.clear();
    keyring = { operatorKeyring: false, workflowKeyringPath: '' };
    delete process.env.MFA_ENCRYPTION_KEY;
  });

  afterEach(async () => {
    delete process.env.MFA_ENCRYPTION_KEY;
    await rm(directory, { recursive: true, force: true });
  });

  it('extracts, prepares and records the staged state with its checksums', async () => {
    missingImages.add('rebroid/redroid:14.0.0-gapps');

    const result = await stage();

    const staged = join(stagingDir, 'staged');
    expect(await readFile(join(staged, 'web/mfa-encryption-key'), 'utf8')).toBe(
      TEST_MFA_KEY,
    );
    expect(
      await readFile(join(staged, 'secrets/workflow-input-keys'), 'utf8'),
    ).toBe(TEST_WORKFLOW_KEYRING);
    expect(
      await readFile(join(staged, 'web/device-icons/signal.png'), 'utf8'),
    ).toBe('signal icon');
    expect(
      await readFile(
        join(staged, 'orchestrator/orchestrator-settings.json'),
        'utf8',
      ),
    ).toBe('{"restored":true}\n');
    expect(
      await readFile(
        join(staged, 'orchestrator/runtime-snapshots/signal/state.json'),
        'utf8',
      ),
    ).toBe('{"snapshot":"restored"}');
    expect((await stat(stagingDir)).mode & 0o777).toBe(0o700);

    expect(result.web).toEqual({
      schemaVersionBefore: 9,
      schemaVersionAfter: 14,
      apiTokenCount: 2,
      userCount: 4,
    });
    expect(result.orchestrator.devices.map(({ id }) => id).sort()).toEqual(
      Object.values(FIXTURE_DEVICES).sort(),
    );
    expect(result.orchestrator.devices.every((d) => d.imageMissing)).toBe(true);
    expect(
      result.orchestrator.devices.find((d) => d.id === FIXTURE_DEVICES.banking)
        ?.volumes,
    ).toEqual([
      {
        volumeName: 'restored-data-9e7c4a102b8d-default',
        profiles: ['default'],
      },
    ]);

    expect(Object.keys(result.stagedChecksums).sort()).toEqual([
      'staged/orchestrator/orchestrator-settings.json',
      'staged/orchestrator/orchestrator.sqlite',
      'staged/orchestrator/runtime-snapshots/signal/state.json',
      'staged/secrets/workflow-input-keys',
      'staged/web/device-icons/signal.png',
      'staged/web/mfa-encryption-key',
      'staged/web/web.sqlite',
    ]);
    for (const [path, checksum] of Object.entries(result.stagedChecksums))
      expect(await sha256(join(stagingDir, path))).toBe(checksum);

    const record = JSON.parse(
      await readFile(join(stagingDir, 'staging.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(record).toEqual(
      expect.objectContaining({
        archive: {
          fileName: 'rebroid-backup-20261201T100000Z.zip',
          sizeBytes: (await stat(archivePath)).size,
          key: expect.any(String),
        },
        stagedChecksums: result.stagedChecksums,
        web: result.web,
        orchestrator: result.orchestrator,
      }),
    );
  });

  it('stages the external ADB key files with their modes', async () => {
    await stage({
      secrets: {
        workflowKeyring: TEST_WORKFLOW_KEYRING,
        externalAdbKey: [
          {
            name: 'adbkey',
            contentBase64: Buffer.from('private').toString('base64'),
            mode: 0o600,
          },
          {
            name: 'adbkey.pub',
            contentBase64: Buffer.from('public').toString('base64'),
            mode: 0o644,
          },
        ],
      },
    });

    const keys = join(stagingDir, 'staged/secrets/external-adb-keys');
    expect(await readFile(join(keys, 'adbkey'), 'utf8')).toBe('private');
    expect((await stat(join(keys, 'adbkey.pub'))).mode & 0o777).toBe(0o644);
    expect(existsSync(join(stagingDir, 'staged/web/mfa-encryption-key'))).toBe(
      false,
    );
  });

  it('refuses a damaged entry before extracting anything', async () => {
    const error = await refusal(
      stage({ corruptEntry: 'orchestrator/orchestrator.sqlite' }),
    );

    expect(error.code).toBe('checksum_mismatch');
    expect(existsSync(stagingDir)).toBe(false);
  });

  it('refuses damaged device data and removes what it extracted', async () => {
    const error = await refusal(
      stage({ volumes: [testVolume], corruptEntry: 'volumes/0.tar.zst' }),
    );

    expect(error.code).toBe('checksum_mismatch');
    expect(existsSync(stagingDir)).toBe(false);
  });

  it('reports a wrong passphrase without reading the device data first', async () => {
    const error = await refusal(
      stage(
        { volumes: [testVolume], corruptEntry: 'volumes/0.tar.zst' },
        { passphrase: 'not the passphrase' },
      ),
    );

    expect(error.code).toBe('wrong_passphrase');
  });

  it('refuses a newer backup without reading the device data first', async () => {
    const error = await refusal(
      stage({
        volumes: [testVolume],
        corruptEntry: 'volumes/0.tar.zst',
        webSchemaVersion: 9_999,
      }),
    );

    expect(error.code).toBe('backup_newer');
  });

  it('reports the bytes it has checked out of the total', async () => {
    const manifest = await writeTestBackup(archivePath, {
      volumes: [testVolume],
    });
    const progress: Array<{ bytesVerified: number; totalBytes: number }> = [];

    await stager().stage({
      archivePath,
      passphrase: TEST_PASSPHRASE,
      stagingDir,
      signal: new AbortController().signal,
      onProgress: (update) => progress.push(update),
    });

    const total = manifest.entries.reduce(
      (sum, entry) => sum + entry.sizeBytes,
      0,
    );
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.every((update) => update.totalBytes === total)).toBe(true);
    expect(progress.at(-1)?.bytesVerified).toBe(total);
  });

  it('refuses a file that is not a backup', async () => {
    await writeTestBackup(archivePath);
    const error = await refusal(
      stager().stage({
        archivePath: join(directory, 'missing.zip'),
        passphrase: TEST_PASSPHRASE,
        stagingDir,
        signal: new AbortController().signal,
      }),
    );

    expect(error.code).toBe('archive_invalid');
  });

  it('keeps the key of an encrypted backup for the restart, and no key of a readable one', async () => {
    const archiveRecord = async () =>
      (
        JSON.parse(
          await readFile(join(stagingDir, 'staging.json'), 'utf8'),
        ) as { archive: { key?: string } }
      ).archive;

    const encrypted = await stage();
    expect(encrypted.manifest.encrypted).toBe(true);
    expect(Buffer.from((await archiveRecord()).key!, 'base64')).toHaveLength(
      32,
    );
    expect((await stat(join(stagingDir, 'staging.json'))).mode & 0o777).toBe(
      0o600,
    );

    await rm(stagingDir, { recursive: true });
    const readable = await stage({ passphrase: null }, { passphrase: null });
    expect(readable.manifest.encrypted).toBe(false);
    expect(await archiveRecord()).not.toHaveProperty('key');
  });

  it.each([
    ['all of it is encrypted', false],
    ['only the keys are sealed', true],
  ])(
    'refuses a wrong or missing passphrase when %s',
    async (_what, released) => {
      const wrong = await refusal(
        stage({ released }, { passphrase: 'not the passphrase' }),
      );
      const missing = await refusal(stage({ released }, { passphrase: null }));

      expect(wrong.code).toBe('wrong_passphrase');
      expect(missing.code).toBe('passphrase_required');
      expect(existsSync(stagingDir)).toBe(false);
    },
  );

  it('stages a backup without a passphrase and its keys', async () => {
    const result = await stage({ passphrase: null }, { passphrase: null });

    expect(result.manifest.secrets.protection).toBe('none');
    await expect(
      readFile(join(stagingDir, 'staged/web/mfa-encryption-key'), 'utf8'),
    ).resolves.toBe(TEST_MFA_KEY);
  });

  it('refuses a tampered unprotected secrets entry by its checksum', async () => {
    const error = await refusal(
      stage(
        { passphrase: null, corruptEntry: 'secrets.sealed' },
        { passphrase: null },
      ),
    );

    expect(error.code).toBe('checksum_mismatch');
  });

  it('refuses when the host sets MFA_ENCRYPTION_KEY in its environment', async () => {
    process.env.MFA_ENCRYPTION_KEY = 'managed-by-the-operator';

    const error = await refusal(stage());

    expect(error.code).toBe('environment_keys');
    expect(error.message).toContain('MFA_ENCRYPTION_KEY');
    expect(existsSync(stagingDir)).toBe(false);
  });

  it("refuses when an operator's keyring file lacks a key of the backup", async () => {
    keyring = {
      operatorKeyring: true,
      workflowKeyringPath: join(directory, 'operator-keyring'),
    };

    const missing = await refusal(stage());
    expect(missing.code).toBe('keyring_mismatch');
    expect(missing.message).toContain('WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE');

    await writeFile(keyring.workflowKeyringPath, 'cd'.repeat(32));
    const other = await refusal(stage());
    expect(other.code).toBe('keyring_mismatch');
    expect(other.message).not.toContain(TEST_WORKFLOW_KEYRING);
    expect(existsSync(stagingDir)).toBe(false);

    await writeFile(
      keyring.workflowKeyringPath,
      `${'cd'.repeat(32)},${TEST_WORKFLOW_KEYRING}\n`,
    );
    await expect(stage()).resolves.toMatchObject({ stagingDir });
  });

  it('names the GPU of the backup that this server does not have', async () => {
    const renderDevice = '/dev/dri/renderD9999';
    const result = await stage({
      settings: JSON.stringify({
        androidRendering: { mode: 'host', renderDevice },
      }),
    });
    expect(result.missingRenderDevice).toBe(renderDevice);
  });

  it('takes the settings of an earlier release, whose AI provider keys are plain', async () => {
    const settings = JSON.stringify({
      formatVersion: 1,
      aiProviders: [{ id: 'openai', apiKey: 'sk-test' }],
    });

    await stage({ settings });

    expect(
      await readFile(
        join(stagingDir, 'staged/orchestrator/orchestrator-settings.json'),
        'utf8',
      ),
    ).toBe(settings);
  });

  it('refuses a backup with a newer web schema and names the version to update to', async () => {
    const error = await refusal(
      stage({ webSchemaVersion: 9_999, rebroidVersion: 'v9.9.9' }),
    );

    expect(error.code).toBe('backup_newer');
    expect(error.details).toEqual(
      expect.objectContaining({ requiredVersion: 'v9.9.9' }),
    );
  });

  it('refuses a backup with an unknown orchestrator migration', async () => {
    const error = await refusal(
      stage({ extraMigrations: ['FromTheFuture1900000000000'] }),
    );

    expect(error.code).toBe('backup_newer');
    expect(error.message).toContain('FromTheFuture1900000000000');
  });
});
