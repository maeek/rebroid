import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BackupArchiveWriter } from '../../archive/backup-archive-writer';
import {
  DEFAULT_BACKUP_OPTIONS,
  type BackupOptions,
} from '../../archive/backup-options';
import {
  BACKUP_SECRETS_ENTRY,
  sealBackupSecrets,
  type BackupSecretsPayload,
} from '../../archive/backup-secrets';
import {
  createBackupManifest,
  serializeBackupManifest,
  type BackupManifest,
} from '../../archive/manifest';

export const TEST_PASSPHRASE = 'correct horse battery';
export const TEST_WORKFLOW_KEYRING = 'ab'.repeat(32);
export const TEST_MFA_KEY = 'restored-mfa-key-with-enough-characters';
export const TEST_APK = Buffer.from('restored apk bytes');
export const TEST_APK_SHA = createHash('sha256').update(TEST_APK).digest('hex');
/** Release fixture devices with persistent profiles. */
export const FIXTURE_DEVICES = {
  signal: '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01',
  banking: '9e7c4a10-2b8d-4d3e-8f60-1a2b3c4d5e02',
  scratch: 'c41d5e6f-7a8b-4c9d-a0e1-f2a3b4c5d603',
} as const;

const fixtures = join(__dirname, '../../../../test/fixtures/releases/v0.7.0');
export const ORCHESTRATOR_FIXTURE = join(fixtures, 'orchestrator.sqlite');
export const WEB_FIXTURE = join(
  __dirname,
  '../../../../../web/test/fixtures/releases/v0.7.0/web.sqlite',
);
export const WEB_RESTORE_CLI = join(
  __dirname,
  '../../../../../web/src/server/persistence/restore/cli.ts',
);

const readFixture = <T>(path: string, sql: string) => {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare(sql).all() as T[];
  } finally {
    db.close();
  }
};

export interface TestBackupVolume {
  applicationId: string;
  applicationName: string;
  profiles: string[];
  content: Buffer;
}

export interface TestBackupOptions {
  options?: Partial<BackupOptions>;
  secrets?: BackupSecretsPayload;
  /** Content of the orchestrator's settings file. */
  settings?: string;
  volumes?: TestBackupVolume[];
  apks?: Buffer[];
  webSchemaVersion?: number;
  extraMigrations?: string[];
  rebroidVersion?: string;
  /** Null stores the keys without a passphrase; defaults to TEST_PASSPHRASE. */
  passphrase?: string | null;
  /** Changes an entry after its checksum is recorded. */
  corruptEntry?: string;
}

/**
 * Writes a real backup archive from the release fixtures, the way a backup
 * job does, with a cheap key derivation.
 */
export async function writeTestBackup(
  path: string,
  request: TestBackupOptions = {},
): Promise<BackupManifest> {
  const writer = await BackupArchiveWriter.create(path);
  const add = async (
    name: string,
    content: Buffer,
    compression: 'deflate' | 'store' = 'deflate',
  ) => {
    const data = Buffer.from(content);
    if (request.corruptEntry === name) data[data.length - 1] ^= 0xff;
    const entry = await writer.addEntry(name, data, { compression });
    return request.corruptEntry === name
      ? {
          ...entry,
          sha256: createHash('sha256').update(content).digest('hex'),
        }
      : entry;
  };
  const entries = [];
  entries.push(await add('web/web.sqlite', readFileSync(WEB_FIXTURE)));
  entries.push(
    await add('web/device-icons/signal.png', Buffer.from('signal icon')),
  );
  entries.push(
    await add(
      'orchestrator/orchestrator.sqlite',
      readFileSync(ORCHESTRATOR_FIXTURE),
    ),
  );
  entries.push(
    await add(
      'orchestrator/orchestrator-settings.json',
      Buffer.from(request.settings ?? '{"restored":true}\n'),
    ),
  );
  entries.push(
    await add(
      'orchestrator/runtime-snapshots/signal/state.json',
      Buffer.from('{"snapshot":"restored"}'),
    ),
  );
  const sealed = await sealBackupSecrets(
    request.secrets ?? {
      workflowKeyring: TEST_WORKFLOW_KEYRING,
      mfaKey: TEST_MFA_KEY,
    },
    request.passphrase === null
      ? undefined
      : (request.passphrase ?? TEST_PASSPHRASE),
    { N: 1024, r: 8, p: 1 },
  );
  entries.push(await add(BACKUP_SECRETS_ENTRY, sealed.sealed, 'store'));
  const apks: BackupManifest['apks'] = [];
  for (const apk of request.apks ?? []) {
    const sha256 = createHash('sha256').update(apk).digest('hex');
    const entry = await add(`apks/${sha256}.apk`, apk, 'store');
    entries.push(entry);
    apks.push({ sha256, entry: entry.name, sizeBytes: entry.sizeBytes });
  }
  const volumes: BackupManifest['volumes'] = [];
  for (const volume of request.volumes ?? []) {
    const entry = await add(
      `volumes/${volumes.length}.tar.zst`,
      volume.content,
      'store',
    );
    entries.push(entry);
    volumes.push({
      entry: entry.name,
      applicationId: volume.applicationId,
      applicationName: volume.applicationName,
      profiles: volume.profiles,
      sizeBytes: entry.sizeBytes,
    });
  }
  const [{ user_version: webSchemaVersion }] = readFixture<{
    user_version: number;
  }>(WEB_FIXTURE, 'PRAGMA user_version');
  const migrations = readFixture<{ name: string }>(
    ORCHESTRATOR_FIXTURE,
    'SELECT name FROM migrations ORDER BY id',
  ).map(({ name }) => name);
  const manifest = createBackupManifest({
    rebroidVersion: request.rebroidVersion ?? 'v0.8.0',
    createdAt: '2026-12-01T10:00:00.000Z',
    web: { schemaVersion: request.webSchemaVersion ?? webSchemaVersion },
    orchestrator: {
      migrations: [...migrations, ...(request.extraMigrations ?? [])],
    },
    options: { ...DEFAULT_BACKUP_OPTIONS, ...request.options },
    secrets: {
      entry: BACKUP_SECRETS_ENTRY,
      contents: sealed.contents,
      ...sealed.sealing,
    },
    entries,
    apks,
    volumes,
    skippedDevices: [],
  });
  await writer.addEntry('manifest.json', serializeBackupManifest(manifest), {
    compression: 'deflate',
  });
  await writer.finish();
  return manifest;
}
