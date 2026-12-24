import { backupPassphraseMinLength } from '@rebroid/core/contracts/backup-files';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt,
  type BinaryLike,
  type ScryptOptions,
} from 'node:crypto';
import { z } from 'zod';
import type { BackupOptions } from './backup-options';

/** The archive entry that holds the sealed secrets. */
export const BACKUP_SECRETS_ENTRY = 'secrets.sealed';
export const BACKUP_PASSPHRASE_MIN_LENGTH = backupPassphraseMinLength;

export type BackupSecretsContent =
  'workflowKeyring' | 'mfaKey' | 'externalAdbKey';

interface BackupExternalAdbKeyFile {
  name: string;
  contentBase64: string;
  mode: number;
}

export interface BackupSecretsPayload {
  /** Contents of the workflow keyring file (comma-separated hex keys). */
  workflowKeyring?: string;
  /** Web's MFA_ENCRYPTION_KEY value. */
  mfaKey?: string;
  /** Files of the external ADB broker key directory. */
  externalAdbKey?: BackupExternalAdbKeyFile[];
}

interface BackupSecretsKdf {
  name: 'scrypt';
  N: number;
  r: number;
  p: number;
  /** Base64. */
  salt: string;
}

/** How the secrets entry is stored, as the manifest records it. */
export type BackupSecretsSealing =
  | { protection: 'passphrase'; kdf: BackupSecretsKdf; cipher: 'aes-256-gcm' }
  /** Plain JSON; only the manifest checksum guards it. */
  | { protection: 'none' };

export interface SealedBackupSecrets {
  sealed: Buffer;
  sealing: BackupSecretsSealing;
  contents: BackupSecretsContent[];
}

export class WrongPassphraseError extends Error {
  override name = 'WrongPassphraseError';
  constructor() {
    super('The passphrase does not open this backup.');
  }
}

export class PassphraseRequiredError extends Error {
  override name = 'PassphraseRequiredError';
  constructor() {
    super('This backup is protected by a passphrase. Enter it to restore.');
  }
}

const DEFAULT_COST = { N: 2 ** 17, r: 8, p: 1 };
const MAX_KDF_MEMORY = 256 * 1024 * 1024;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const AAD = Buffer.from('rebroid-backup-secrets/1');
const CONTENT_ORDER: readonly BackupSecretsContent[] = [
  'workflowKeyring',
  'mfaKey',
  'externalAdbKey',
];

const payloadSchema = z.strictObject({
  workflowKeyring: z.string().optional(),
  mfaKey: z.string().optional(),
  externalAdbKey: z
    .array(
      z.strictObject({
        name: z
          .string()
          .regex(/^[^/\\\0]+$/)
          .refine((name) => name !== '..'),
        contentBase64: z.base64(),
        mode: z.number().int().min(0).max(0o7777),
      }),
    )
    .optional(),
});

/**
 * Picks the secrets a backup with these options carries. The external ADB key
 * is opt-in; secrets this host does not have are left out.
 */
export function backupSecretsPayload(
  sources: BackupSecretsPayload,
  options: Pick<BackupOptions, 'includeExternalAdbKey'>,
): BackupSecretsPayload {
  const payload: BackupSecretsPayload = {};
  if (sources.workflowKeyring)
    payload.workflowKeyring = sources.workflowKeyring;
  if (sources.mfaKey) payload.mfaKey = sources.mfaKey;
  if (options.includeExternalAdbKey && sources.externalAdbKey?.length)
    payload.externalAdbKey = sources.externalAdbKey;
  return payload;
}

/** True for a passphrase that is set but shorter than the minimum. */
export function isTooShortBackupPassphrase(passphrase: string | undefined) {
  return (
    passphrase !== undefined &&
    passphrase !== '' &&
    [...passphrase].length < BACKUP_PASSPHRASE_MIN_LENGTH
  );
}

/**
 * Seals the payload as `iv(12) || tag(16) || ciphertext` with a key derived
 * from the passphrase. Without a passphrase the payload is stored as plain
 * JSON, protected only by keeping the file private.
 */
export async function sealBackupSecrets(
  payload: BackupSecretsPayload,
  passphrase: string | undefined,
  cost: { N: number; r: number; p: number } = DEFAULT_COST,
): Promise<SealedBackupSecrets> {
  if (isTooShortBackupPassphrase(passphrase))
    throw new Error(
      `The backup passphrase must be at least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters.`,
    );
  const plain = payloadSchema.parse(payload);
  const contents = CONTENT_ORDER.filter(
    (content) => plain[content] !== undefined,
  );
  if (!passphrase)
    return {
      sealed: Buffer.from(JSON.stringify(plain), 'utf8'),
      sealing: { protection: 'none' },
      contents,
    };
  const kdf: BackupSecretsKdf = {
    name: 'scrypt',
    ...cost,
    salt: randomBytes(SALT_BYTES).toString('base64'),
  };
  const key = await deriveKey(passphrase, kdf);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(plain), 'utf8'),
    cipher.final(),
  ]);
  return {
    sealed: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]),
    sealing: { protection: 'passphrase', kdf, cipher: 'aes-256-gcm' },
    contents,
  };
}

/**
 * Opens a secrets entry. For a protected entry, throws PassphraseRequiredError
 * without a passphrase and WrongPassphraseError when the passphrase (or the
 * entry) does not authenticate; nothing is returned unless the whole entry
 * does. An unprotected entry ignores the passphrase.
 */
export async function openBackupSecrets(
  sealed: Buffer,
  passphrase: string | undefined,
  sealing: BackupSecretsSealing,
): Promise<BackupSecretsPayload> {
  if (sealing.protection === 'none') return parsePayload(sealed);
  if (!passphrase) throw new PassphraseRequiredError();
  const { kdf } = sealing;
  if (sealed.length < IV_BYTES + TAG_BYTES)
    throw new Error('The sealed secrets entry is truncated.');
  const key = await deriveKey(passphrase, kdf);
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    sealed.subarray(0, IV_BYTES),
  );
  decipher.setAAD(AAD);
  decipher.setAuthTag(sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  let plain: Buffer;
  try {
    plain = Buffer.concat([
      decipher.update(sealed.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]);
  } catch {
    throw new WrongPassphraseError();
  }
  return parsePayload(plain);
}

function parsePayload(plain: Buffer): BackupSecretsPayload {
  let json: unknown;
  try {
    json = JSON.parse(plain.toString('utf8'));
  } catch {
    throw new Error('The secrets entry is not valid JSON.');
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success)
    throw new Error('The sealed secrets entry has an unknown layout.');
  return parsed.data;
}

function deriveKey(passphrase: string, kdf: BackupSecretsKdf) {
  const { N, r, p } = kdf;
  const supported =
    kdf.name === 'scrypt' &&
    [N, r, p].every(Number.isSafeInteger) &&
    N >= 2 &&
    (N & (N - 1)) === 0 &&
    r >= 1 &&
    p >= 1 &&
    p <= 16 &&
    128 * N * r <= MAX_KDF_MEMORY / 2;
  if (!supported)
    return Promise.reject(
      new Error('The backup uses unsupported key derivation settings.'),
    );
  return scryptAsync(
    passphrase.normalize('NFC'),
    Buffer.from(kdf.salt, 'base64'),
    KEY_BYTES,
    { N, r, p, maxmem: MAX_KDF_MEMORY },
  );
}

function scryptAsync(
  password: BinaryLike,
  salt: BinaryLike,
  length: number,
  options: ScryptOptions,
) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, length, options, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
}
