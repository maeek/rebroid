import { z } from 'zod';
import { BackupArchiveError } from './backup-archive-error';
import { parseBackupOptions, type BackupOptions } from './backup-options';
import {
  BACKUP_SECRETS_ENTRY,
  type BackupSecretsContent,
  type BackupSecretsSealing,
} from './backup-secrets';

const BACKUP_FORMAT = 'rebroid-backup';
/**
 * Version 2 adds secrets stored without a passphrase. Passphrase-protected
 * backups are still written as version 1, so older Rebroid versions keep
 * restoring them; they refuse version 2 as an unknown format.
 */
type BackupFormatVersion = 1 | 2;
/** Written last; not listed in the manifest's own entries. */
export const BACKUP_MANIFEST_ENTRY = 'manifest.json';

export type BackupEntryCompression = 'deflate' | 'store';
type BackupSkipReason = 'running' | 'busy' | 'stop_failed' | 'volume_missing';

export interface BackupManifestEntry {
  name: string;
  /** SHA-256 (hex) of the entry's uncompressed content. */
  sha256: string;
  /** Uncompressed size. */
  sizeBytes: number;
  compression: BackupEntryCompression;
}

/** The in-memory manifest every format version is read into. */
export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  formatVersion: BackupFormatVersion;
  rebroidVersion: string;
  /** ISO timestamp. */
  createdAt: string;
  web: { schemaVersion: number };
  /** Names from the TypeORM `migrations` table, in order. */
  orchestrator: { migrations: string[] };
  options: BackupOptions;
  /** Version 1 manifests carry no `protection`; they are all passphrase-protected. */
  secrets: {
    entry: typeof BACKUP_SECRETS_ENTRY;
    contents: BackupSecretsContent[];
  } & BackupSecretsSealing;
  /** Every entry except the manifest itself. */
  entries: BackupManifestEntry[];
  apks: Array<{ sha256: string; entry: string; sizeBytes: number }>;
  /** Identified by application and profiles, never by Docker volume name. */
  volumes: Array<{
    entry: string;
    applicationId: string;
    applicationName: string;
    /** Persistent profile names this volume serves ('default' for the default profile). */
    profiles: string[];
    sizeBytes: number;
  }>;
  skippedDevices: Array<{
    applicationId: string;
    name: string;
    reason: BackupSkipReason;
    message: string;
  }>;
}

export function createBackupManifest(
  fields: Omit<BackupManifest, 'format' | 'formatVersion'>,
): BackupManifest {
  return {
    format: BACKUP_FORMAT,
    formatVersion: fields.secrets.protection === 'none' ? 2 : 1,
    ...fields,
  };
}

export function serializeBackupManifest(manifest: BackupManifest): Buffer {
  return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/**
 * Reads a manifest of any shipped format version into the current shape.
 * Throws BackupArchiveError: `unknown_format` for another format or a newer
 * version, `archive_invalid` for a malformed manifest.
 */
export function readBackupManifest(json: Buffer | string): BackupManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json.toString());
  } catch {
    throw invalid('The backup manifest is not valid JSON.');
  }
  const header = z
    .object({ format: z.string(), formatVersion: z.number() })
    .safeParse(parsed);
  if (!header.success || header.data.format !== BACKUP_FORMAT)
    throw new BackupArchiveError(
      'unknown_format',
      'The file is not a Rebroid backup.',
    );
  const reader = manifestReaders[header.data.formatVersion];
  if (!reader)
    throw new BackupArchiveError(
      'unknown_format',
      `Backup format version ${header.data.formatVersion} is not supported by this version of Rebroid.`,
      { formatVersion: header.data.formatVersion },
    );
  return reader(parsed);
}

export type BackupCompatibility =
  | { ok: true }
  | {
      ok: false;
      reason: 'web_schema_newer' | 'orchestrator_migration_unknown';
      /** The Rebroid version that made the backup; update to at least this. */
      requiredVersion: string;
      detail: string;
    };

/** A backup is restorable when this build knows its web schema and every orchestrator migration in it. */
export function checkBackupCompatibility(
  manifest: BackupManifest,
  current: {
    webSchemaVersion: number;
    orchestratorMigrations: readonly string[];
  },
): BackupCompatibility {
  const requiredVersion = manifest.rebroidVersion;
  if (manifest.web.schemaVersion > current.webSchemaVersion)
    return {
      ok: false,
      reason: 'web_schema_newer',
      requiredVersion,
      detail: `The backup's web database schema version ${manifest.web.schemaVersion} is newer than version ${current.webSchemaVersion} supported here.`,
    };
  const known = new Set(current.orchestratorMigrations);
  const unknown = manifest.orchestrator.migrations.filter(
    (name) => !known.has(name),
  );
  if (unknown.length)
    return {
      ok: false,
      reason: 'orchestrator_migration_unknown',
      requiredVersion,
      detail: `The backup's orchestrator database has migrations this version does not know: ${unknown.join(', ')}.`,
    };
  return { ok: true };
}

/** A relative path inside the archive: no absolute paths, `.`/`..` segments or backslashes. */
export function isSafeBackupEntryName(name: string) {
  return (
    name.length > 0 &&
    Buffer.byteLength(name) <= 1024 &&
    !/[\\\0]/.test(name) &&
    name
      .split('/')
      .every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);
const byteCount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const entryName = z
  .string()
  .refine(
    isSafeBackupEntryName,
    'Entry names must be relative paths inside the archive.',
  )
  .refine((name) => name !== BACKUP_MANIFEST_ENTRY, 'Reserved entry name.');

/** A device a backup left out, as manifests and backup jobs record it. */
export const skippedDeviceSchema = z.object({
  applicationId: z.string().min(1),
  name: z.string(),
  reason: z.enum(['running', 'busy', 'stop_failed', 'volume_missing']),
  message: z.string(),
});

const kdfSchema = z.object({
  name: z.literal('scrypt'),
  N: z.number().int().positive(),
  r: z.number().int().positive(),
  p: z.number().int().positive(),
  salt: z.base64().min(1),
});
const secretsBase = {
  entry: z.literal(BACKUP_SECRETS_ENTRY),
  contents: z.array(z.enum(['workflowKeyring', 'mfaKey', 'externalAdbKey'])),
};
const passphraseSecretsSchema = z.object({
  ...secretsBase,
  protection: z.literal('passphrase'),
  kdf: kdfSchema,
  cipher: z.literal('aes-256-gcm'),
});

const manifestV1Schema = z.object({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.literal(1),
  rebroidVersion: z.string().min(1).max(200),
  createdAt: z.iso.datetime({ offset: true }),
  web: z.object({ schemaVersion: z.number().int().positive() }),
  orchestrator: z.object({ migrations: z.array(z.string().min(1).max(500)) }),
  options: z.unknown(),
  // Version 1 predates `protection`; every version 1 backup has a passphrase.
  secrets: passphraseSecretsSchema.extend({
    protection: z.literal('passphrase').default('passphrase'),
  }),
  entries: z.array(
    z.object({
      name: entryName,
      sha256: sha256Hex,
      sizeBytes: byteCount,
      compression: z.enum(['deflate', 'store']),
    }),
  ),
  apks: z.array(
    z.object({ sha256: sha256Hex, entry: entryName, sizeBytes: byteCount }),
  ),
  volumes: z.array(
    z.object({
      entry: entryName,
      applicationId: z.string().min(1),
      applicationName: z.string(),
      profiles: z.array(z.string().min(1)).min(1),
      sizeBytes: byteCount,
    }),
  ),
  skippedDevices: z.array(skippedDeviceSchema),
});

const manifestV2Schema = manifestV1Schema.extend({
  formatVersion: z.literal(2),
  secrets: z.discriminatedUnion('protection', [
    passphraseSecretsSchema,
    z.object({ ...secretsBase, protection: z.literal('none') }),
  ]),
});

function readManifestWith(
  schema: z.ZodType<
    z.infer<typeof manifestV2Schema> | z.infer<typeof manifestV1Schema>
  >,
) {
  return (input: unknown): BackupManifest => {
    const parsed = schema.safeParse(input);
    if (!parsed.success)
      throw invalid(
        `The backup manifest is malformed: ${z.prettifyError(parsed.error)}`,
      );
    return checkManifest(parsed.data);
  };
}

function checkManifest(
  data: z.infer<typeof manifestV1Schema> | z.infer<typeof manifestV2Schema>,
): BackupManifest {
  const { options, ...manifest } = data;
  let readOptions: BackupOptions;
  try {
    readOptions = parseBackupOptions(options);
  } catch (error) {
    throw invalid((error as Error).message);
  }

  const entries = new Map<string, BackupManifestEntry>();
  for (const entry of manifest.entries) {
    if (entries.has(entry.name))
      throw invalid(`The backup manifest lists ${entry.name} twice.`);
    entries.set(entry.name, entry);
  }
  const requireEntry = (name: string) => {
    const entry = entries.get(name);
    if (!entry)
      throw invalid(`The backup manifest refers to a missing entry ${name}.`);
    return entry;
  };
  requireEntry(manifest.secrets.entry);
  for (const apk of manifest.apks)
    if (requireEntry(apk.entry).sha256 !== apk.sha256)
      throw invalid(`The checksum of ${apk.entry} does not match its APK.`);
  for (const volume of manifest.volumes) requireEntry(volume.entry);

  return { ...manifest, options: readOptions };
}

const manifestReaders: Partial<
  Record<number, (input: unknown) => BackupManifest>
> = {
  1: readManifestWith(manifestV1Schema),
  2: readManifestWith(manifestV2Schema),
};

function invalid(message: string) {
  return new BackupArchiveError('archive_invalid', message);
}
