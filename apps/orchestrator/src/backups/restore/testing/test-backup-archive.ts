import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BackupArchiveReader } from '../../archive/backup-archive-reader';
import { BackupArchiveWriter } from '../../archive/backup-archive-writer';
import { BackupContentWriter } from '../../archive/backup-content-writer';
import {
  DEFAULT_BACKUP_OPTIONS,
  type BackupOptions,
} from '../../archive/backup-options';
import {
  BACKUP_SECRETS_ENTRY,
  serializeBackupSecrets,
  type BackupSecretsPayload,
} from '../../archive/backup-secrets';
import type { BackupManifest } from '../../archive/manifest';
import {
  manifestJson,
  releasedManifest,
  sealReleasedSecrets,
} from '../../archive/testing/released-formats';
import { builtFrom } from '../../../../../../test/built';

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
const WEB_RESTORE_CLI = join(
  __dirname,
  '../../../../../web/src/server/persistence/restore/cli.ts',
);
/** The same command as one file, which starts faster. The stager's spec runs it from its source, as a deployment does. */
export const bundledWebRestoreCli = () => builtFrom(WEB_RESTORE_CLI);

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
  /** Files uploaded for image builds, by name. Only the current format holds them. */
  buildFiles?: Record<string, Buffer>;
  /** Definitions of machines, by path. Only the current format holds them. */
  definitions?: Record<string, string>;
  /** Writes the format of releases up to v1.0.0. The options, volumes and corruptEntry need it. */
  released?: boolean;
  webSchemaVersion?: number;
  extraMigrations?: string[];
  rebroidVersion?: string;
  /** Null stores the keys without a passphrase; defaults to TEST_PASSPHRASE. */
  passphrase?: string | null;
  /** Changes an entry after its checksum is recorded. */
  corruptEntry?: string;
}

const TEST_KEY_COST = { N: 1024, r: 8, p: 1 };

/**
 * Writes a real backup archive from the release fixtures, the way a backup
 * job does, with a cheap key derivation, and returns its manifest.
 */
export async function writeTestBackup(
  path: string,
  request: TestBackupOptions = {},
): Promise<BackupManifest> {
  const passphrase =
    request.passphrase === null
      ? undefined
      : (request.passphrase ?? TEST_PASSPHRASE);
  const released =
    request.released ??
    Boolean(request.volumes || request.corruptEntry || request.options);
  await (released ? writeReleasedBackup : writeCurrentBackup)(
    path,
    request,
    passphrase,
  );
  const reader = await BackupArchiveReader.open(path);
  try {
    return await reader.unlock({ passphrase });
  } finally {
    reader.close();
  }
}

const stateEntries = (request: TestBackupOptions): Array<[string, Buffer]> => [
  ['web/web.sqlite', readFileSync(WEB_FIXTURE)],
  ['web/device-icons/signal.png', Buffer.from('signal icon')],
  ['orchestrator/orchestrator.sqlite', readFileSync(ORCHESTRATOR_FIXTURE)],
  [
    'orchestrator/orchestrator-settings.json',
    Buffer.from(request.settings ?? '{"restored":true}\n'),
  ],
  [
    'orchestrator/runtime-snapshots/signal/state.json',
    Buffer.from('{"snapshot":"restored"}'),
  ],
];

const testSecrets = (request: TestBackupOptions) =>
  request.secrets ?? {
    workflowKeyring: TEST_WORKFLOW_KEYRING,
    mfaKey: TEST_MFA_KEY,
  };

const madeBy = (request: TestBackupOptions) => {
  const [{ user_version: webSchemaVersion }] = readFixture<{
    user_version: number;
  }>(WEB_FIXTURE, 'PRAGMA user_version');
  const migrations = readFixture<{ name: string }>(
    ORCHESTRATOR_FIXTURE,
    'SELECT name FROM migrations ORDER BY id',
  ).map(({ name }) => name);
  return {
    rebroidVersion: request.rebroidVersion ?? 'v0.8.0',
    createdAt: '2026-12-01T10:00:00.000Z',
    web: { schemaVersion: request.webSchemaVersion ?? webSchemaVersion },
    orchestrator: {
      migrations: [...migrations, ...(request.extraMigrations ?? [])],
    },
  };
};

const sha256 = (content: Buffer) =>
  createHash('sha256').update(content).digest('hex');

async function writeCurrentBackup(
  path: string,
  request: TestBackupOptions,
  passphrase: string | undefined,
) {
  const writer = await BackupContentWriter.create(
    path,
    passphrase,
    TEST_KEY_COST,
  );
  for (const [name, content] of stateEntries(request))
    await writer.addEntry(name, content, { compression: 'deflate' });
  const secrets = serializeBackupSecrets(testSecrets(request));
  await writer.addEntry(BACKUP_SECRETS_ENTRY, secrets.content, {
    compression: 'store',
  });
  const add = async (entry: string, content: Buffer) => {
    const { sizeBytes } = await writer.addEntry(entry, content, {
      compression: 'store',
    });
    return { entry, sizeBytes };
  };
  const apks: BackupManifest['apks'] = [];
  for (const apk of request.apks ?? [])
    apks.push({
      sha256: sha256(apk),
      ...(await add(`apks/${sha256(apk)}.apk`, apk)),
    });
  const buildFiles: BackupManifest['buildFiles'] = [];
  for (const [name, content] of Object.entries(request.buildFiles ?? {}))
    buildFiles.push({ name, ...(await add(`build-files/${name}`, content)) });
  const files: BackupManifest['definitions']['files'] = [];
  for (const [name, content] of Object.entries(request.definitions ?? {}))
    files.push(await add(`definitions/${name}`, Buffer.from(content)));
  await writer.finish({
    ...madeBy(request),
    includeUploads: true,
    secretsContents: secrets.contents,
    apks,
    buildFiles,
    definitions: { files, gaps: [] },
  });
}

async function writeReleasedBackup(
  path: string,
  request: TestBackupOptions,
  passphrase: string | undefined,
) {
  const writer = await BackupArchiveWriter.create(path);
  const add = async (
    name: string,
    content: Buffer,
    compression: 'deflate' | 'store' = 'store',
  ) => {
    const data = Buffer.from(content);
    const corrupt = request.corruptEntry === name;
    if (corrupt) data[data.length - 1]! ^= 0xff;
    const entry = await writer.addEntry(name, data, { compression });
    return corrupt ? { ...entry, sha256: sha256(content) } : entry;
  };
  const entries = [];
  for (const [name, content] of stateEntries(request))
    entries.push(await add(name, content, 'deflate'));
  const sealed = await sealReleasedSecrets(
    testSecrets(request),
    passphrase,
    TEST_KEY_COST,
  );
  entries.push(await add(BACKUP_SECRETS_ENTRY, sealed.sealed));
  const apks: BackupManifest['apks'] = [];
  for (const apk of request.apks ?? []) {
    const entry = await add(`apks/${sha256(apk)}.apk`, apk);
    entries.push(entry);
    apks.push({
      sha256: sha256(apk),
      entry: entry.name,
      sizeBytes: entry.sizeBytes,
    });
  }
  const volumes: BackupManifest['volumes'] = [];
  for (const { content, ...volume } of request.volumes ?? []) {
    const entry = await add(`volumes/${volumes.length}.tar.zst`, content);
    entries.push(entry);
    volumes.push({ ...volume, entry: entry.name, sizeBytes: entry.sizeBytes });
  }
  const manifest = releasedManifest({
    ...madeBy(request),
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
  await writer.addEntry('manifest.json', manifestJson(manifest), {
    compression: 'deflate',
  });
  await writer.finish();
}
