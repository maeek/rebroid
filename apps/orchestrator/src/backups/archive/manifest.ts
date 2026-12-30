import { z } from 'zod';
import type { MachineDefinitionGap } from '../../machine-definitions/contracts/machine-definitions.port';
import { BackupArchiveError } from './backup-archive-error';
import {
  newBackupOptions,
  parseBackupOptions,
  type BackupOptions,
} from './backup-options';
import {
  BACKUP_SECRETS_CONTENTS,
  BACKUP_SECRETS_ENTRY,
  type BackupSecretsContent,
  type BackupSecretsSealing,
} from './backup-secrets';
import { passphraseKdfSchema, type PassphraseKdf } from './passphrase-key';

const BACKUP_FORMAT = 'rebroid-backup';
/**
 * The format of a backup, which every release writes to `manifest.json` and
 * reads before anything else. `manifestReaders` has a reader for each one.
 *
 * 1. Everything readable, the keys sealed with a passphrase.
 * 2. As 1, with keys stored without a passphrase.
 * 3. With a passphrase everything is encrypted, also the manifest and the names
 *    of the entries. Holds no device data, but files uploaded for image builds and
 *    the definitions of machines that their hosts keep.
 *
 * A change that an older release would read wrongly needs a new version, a
 * reader of its own and a sample in `test/fixtures/backups`. The readers and
 * samples of released versions stay as they are. `format`, `formatVersion`,
 * `rebroidVersion` and `createdAt` must stay readable at the top of
 * `manifest.json` in every version, because older releases use them to say
 * which version a newer backup needs.
 */
const CURRENT_FORMAT_VERSION = 3;
/** Written last; not listed in the manifest's own entries. */
export const BACKUP_MANIFEST_ENTRY = 'manifest.json';
/** The manifest of an encrypted backup, whose `manifest.json` is only its header. */
export const ENCRYPTED_MANIFEST_ENTRY = 'content/manifest';

export type BackupEntryCompression = 'deflate' | 'store';
type BackupSkipReason = 'running' | 'busy' | 'stop_failed' | 'volume_missing';

export interface BackupManifestEntry {
  name: string;
  /** SHA-256 (hex) of the entry's uncompressed content. */
  sha256: string;
  /** Uncompressed size. */
  sizeBytes: number;
  compression: BackupEntryCompression;
  /** The name an encrypted backup stores the entry under. */
  stored?: string;
}

/** The in-memory manifest every format version is read into. */
export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  rebroidVersion: string;
  /** ISO timestamp. */
  createdAt: string;
  web: { schemaVersion: number };
  /** Names from the TypeORM `migrations` table, in order. */
  orchestrator: { migrations: string[] };
  options: BackupOptions;
  /** Whether the whole archive is encrypted, and not at most its keys. */
  encrypted: boolean;
  secrets: {
    entry: typeof BACKUP_SECRETS_ENTRY;
    contents: BackupSecretsContent[];
  } & BackupSecretsSealing;
  /** Every entry except the manifest itself. */
  entries: BackupManifestEntry[];
  apks: Array<{ sha256: string; entry: string; sizeBytes: number }>;
  /** Files uploaded for image builds, by the name they have in the uploads directory. */
  buildFiles: Array<{ name: string; entry: string; sizeBytes: number }>;
  /** What the hosts of machines keep, as files for people. A restore never applies them. */
  definitions: {
    files: Array<{ entry: string; sizeBytes: number }>;
    /** Hosts whose definitions are missing, or not all there. */
    gaps: MachineDefinitionGap[];
  };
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

/** What is readable of an encrypted backup without its passphrase. */
export interface EncryptedBackupHeader {
  formatVersion: number;
  rebroidVersion: string;
  createdAt: string;
  options: BackupOptions;
  apkCount: number;
  buildFileCount: number;
  definitionCount: number;
  definitionGapCount: number;
  kdf: PassphraseKdf;
  /** SHA-256 of the encrypted manifest as stored, which tells damage from a wrong passphrase. */
  manifestSha256: string;
}

/** What `manifest.json` holds: the manifest, or the header of an encrypted backup. */
export type BackupDescription =
  | { encrypted: false; manifest: BackupManifest }
  | { encrypted: true; header: EncryptedBackupHeader };

/** Whether opening the backup takes a passphrase, for all of it or for its keys. */
export const needsPassphrase = (description: BackupDescription) =>
  description.encrypted || isPassphraseProtected(description.manifest);

export const isPassphraseProtected = ({
  encrypted,
  secrets,
}: Pick<BackupManifest, 'encrypted' | 'secrets'>) =>
  encrypted || secrets.protection === 'passphrase';

/** What a new backup says about itself. */
export type NewBackupManifest = Pick<
  BackupManifest,
  | 'rebroidVersion'
  | 'createdAt'
  | 'web'
  | 'orchestrator'
  | 'encrypted'
  | 'entries'
  | 'apks'
  | 'buildFiles'
  | 'definitions'
> & { includeUploads: boolean; secretsContents: BackupSecretsContent[] };

const toJson = (value: unknown) =>
  Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8');

export const serializeBackupManifest = (manifest: NewBackupManifest) =>
  toJson({
    format: BACKUP_FORMAT,
    formatVersion: CURRENT_FORMAT_VERSION,
    ...manifest,
  });

export const serializeEncryptedHeader = (
  manifest: NewBackupManifest,
  sealing: Pick<EncryptedBackupHeader, 'kdf' | 'manifestSha256'>,
) =>
  toJson({
    format: BACKUP_FORMAT,
    formatVersion: CURRENT_FORMAT_VERSION,
    rebroidVersion: manifest.rebroidVersion,
    createdAt: manifest.createdAt,
    encrypted: true,
    includeUploads: manifest.includeUploads,
    secretsContents: manifest.secretsContents,
    apkCount: manifest.apks.length,
    buildFileCount: manifest.buildFiles.length,
    definitionCount: manifest.definitions.files.length,
    definitionGapCount: manifest.definitions.gaps.length,
    cipher: 'aes-256-gcm',
    ...sealing,
  });

/**
 * Reads `manifest.json` of any format version into the current shape. Throws
 * BackupArchiveError: `unknown_format` for another format, `format_newer` for
 * a version only later releases read, `archive_invalid` for a malformed one.
 */
export function readBackupDescription(
  json: Buffer | string,
): BackupDescription {
  const parsed = parseJson(json);
  const header = z
    .object({
      format: z.literal(BACKUP_FORMAT),
      formatVersion: z.number().int().positive(),
      rebroidVersion: z.string().min(1).max(200).catch(''),
    })
    .safeParse(parsed);
  if (!header.success)
    throw new BackupArchiveError(
      'unknown_format',
      'The file is not a Rebroid backup.',
    );
  const { formatVersion, rebroidVersion } = header.data;
  const reader = manifestReaders[formatVersion];
  if (!reader)
    throw new BackupArchiveError(
      'format_newer',
      `Backup format version ${formatVersion} is newer than this version of Rebroid reads. Update Rebroid to ${rebroidVersion || 'the version that made the backup'} or later to restore it.`,
      { formatVersion, requiredVersion: rebroidVersion },
    );
  return reader(parsed);
}

/** Reads the manifest inside an encrypted backup, and checks that its header belongs to it. */
export function readEncryptedManifest(
  json: Buffer,
  header: EncryptedBackupHeader,
): BackupManifest {
  const manifest = readManifestV3(parseJson(json));
  if (
    !manifest.encrypted ||
    manifest.rebroidVersion !== header.rebroidVersion ||
    manifest.createdAt !== header.createdAt
  )
    throw invalid('The header of the backup does not belong to its content.');
  return manifest;
}

function parseJson(json: Buffer | string): unknown {
  try {
    return JSON.parse(json.toString());
  } catch {
    throw invalid('The backup manifest is not valid JSON.');
  }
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
const skippedDeviceSchema = z.object({
  applicationId: z.string().min(1),
  name: z.string(),
  reason: z.enum(['running', 'busy', 'stop_failed', 'volume_missing']),
  message: z.string(),
});

const secretsBase = {
  entry: z.literal(BACKUP_SECRETS_ENTRY),
  contents: z.array(z.enum(BACKUP_SECRETS_CONTENTS)),
};
const passphraseSecretsSchema = z.object({
  ...secretsBase,
  protection: z.literal('passphrase'),
  kdf: passphraseKdfSchema,
  cipher: z.literal('aes-256-gcm'),
});

const madeBy = {
  format: z.literal(BACKUP_FORMAT),
  rebroidVersion: z.string().min(1).max(200),
  createdAt: z.iso.datetime({ offset: true }),
};
const schemas = {
  web: z.object({ schemaVersion: z.number().int().positive() }),
  orchestrator: z.object({ migrations: z.array(z.string().min(1).max(500)) }),
};
const entryFields = {
  name: entryName,
  sha256: sha256Hex,
  sizeBytes: byteCount,
  compression: z.enum(['deflate', 'store']),
};
const apksSchema = z.array(
  z.object({ sha256: sha256Hex, entry: entryName, sizeBytes: byteCount }),
);

const manifestV1Schema = z.object({
  ...madeBy,
  formatVersion: z.literal(1),
  ...schemas,
  options: z.unknown(),
  // Version 1 predates `protection`; every version 1 backup has a passphrase.
  secrets: passphraseSecretsSchema.extend({
    protection: z.literal('passphrase').default('passphrase'),
  }),
  entries: z.array(z.object(entryFields)),
  apks: apksSchema,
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

/** Definitions have a folder of their own, so none is mistaken for state. */
export const DEFINITIONS_FOLDER = 'definitions/';
const definitionEntry = entryName.startsWith(DEFINITIONS_FOLDER);

const uploadsV3 = {
  includeUploads: z.boolean(),
  secretsContents: z.array(z.enum(BACKUP_SECRETS_CONTENTS)),
};
const manifestV3Schema = z.object({
  ...madeBy,
  formatVersion: z.literal(3),
  ...schemas,
  ...uploadsV3,
  encrypted: z.boolean(),
  entries: z.array(z.object({ ...entryFields, stored: entryName.optional() })),
  apks: apksSchema,
  buildFiles: z.array(
    z.object({
      name: z.string().regex(/^[A-Za-z0-9_-]{1,200}\.context$/),
      entry: entryName,
      sizeBytes: byteCount,
    }),
  ),
  definitions: z.object({
    files: z.array(z.object({ entry: definitionEntry, sizeBytes: byteCount })),
    gaps: z.array(
      z.object({ host: z.string(), reason: z.enum(['away', 'incomplete']) }),
    ),
  }),
});
const encryptedHeaderV3Schema = z.object({
  ...madeBy,
  formatVersion: z.literal(3),
  ...uploadsV3,
  encrypted: z.literal(true),
  apkCount: z.number().int().nonnegative(),
  buildFileCount: z.number().int().nonnegative(),
  definitionCount: z.number().int().nonnegative(),
  definitionGapCount: z.number().int().nonnegative(),
  cipher: z.literal('aes-256-gcm'),
  kdf: passphraseKdfSchema,
  manifestSha256: sha256Hex,
});

const parseWith = <T>(schema: z.ZodType<T>, input: unknown): T => {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    throw invalid(
      `The backup manifest is malformed: ${z.prettifyError(parsed.error)}`,
    );
  return parsed.data;
};

/** The options of formats 1 and 2, which say what an older release copied from devices. */
const readOptions = (options: unknown) => {
  try {
    return parseBackupOptions(options);
  } catch (error) {
    throw invalid((error as Error).message);
  }
};

const readReleasedManifest = (
  schema: z.ZodType<
    z.infer<typeof manifestV1Schema> | z.infer<typeof manifestV2Schema>
  >,
  input: unknown,
): BackupDescription => {
  const { options, ...manifest } = parseWith(schema, input);
  return {
    encrypted: false,
    manifest: checkManifest({
      ...manifest,
      options: readOptions(options),
      encrypted: false,
      buildFiles: [],
      definitions: { files: [], gaps: [] },
    }),
  };
};

const optionsV3 = (contents: {
  includeUploads: boolean;
  secretsContents: BackupSecretsContent[];
}) =>
  newBackupOptions({
    includeUploads: contents.includeUploads,
    includeExternalAdbKey: contents.secretsContents.includes('externalAdbKey'),
  });

function readManifestV3(input: unknown): BackupManifest {
  const parsed = parseWith(manifestV3Schema, input);
  const { includeUploads: _, secretsContents, ...manifest } = parsed;
  if (manifest.encrypted) checkStoredNames(manifest.entries);
  return checkManifest({
    ...manifest,
    options: optionsV3(parsed),
    secrets: {
      entry: BACKUP_SECRETS_ENTRY,
      contents: secretsContents,
      protection: 'none',
    },
    volumes: [],
    skippedDevices: [],
  });
}

function readDescriptionV3(input: unknown): BackupDescription {
  const { encrypted } = parseWith(z.object({ encrypted: z.boolean() }), input);
  if (!encrypted) return { encrypted, manifest: readManifestV3(input) };
  const {
    format: _,
    includeUploads,
    secretsContents,
    ...header
  } = parseWith(encryptedHeaderV3Schema, input);
  return {
    encrypted,
    header: {
      formatVersion: header.formatVersion,
      rebroidVersion: header.rebroidVersion,
      createdAt: header.createdAt,
      options: optionsV3({ includeUploads, secretsContents }),
      apkCount: header.apkCount,
      buildFileCount: header.buildFileCount,
      definitionCount: header.definitionCount,
      definitionGapCount: header.definitionGapCount,
      kdf: header.kdf,
      manifestSha256: header.manifestSha256,
    },
  };
}

/** Every entry of an encrypted backup has a stored name of its own. */
function checkStoredNames(entries: readonly BackupManifestEntry[]) {
  const names = new Set<string>([ENCRYPTED_MANIFEST_ENTRY]);
  for (const { name, stored } of entries) {
    if (!stored || names.has(stored))
      throw invalid(`The backup manifest does not say where ${name} is.`);
    names.add(stored);
  }
}

function checkManifest(manifest: BackupManifest): BackupManifest {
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
  for (const file of manifest.buildFiles) requireEntry(file.entry);
  for (const file of manifest.definitions.files) requireEntry(file.entry);
  for (const volume of manifest.volumes) requireEntry(volume.entry);
  return manifest;
}

const manifestReaders: Partial<
  Record<number, (input: unknown) => BackupDescription>
> = {
  1: (input) => readReleasedManifest(manifestV1Schema, input),
  2: (input) => readReleasedManifest(manifestV2Schema, input),
  3: readDescriptionV3,
};

function invalid(message: string) {
  return new BackupArchiveError('archive_invalid', message);
}
