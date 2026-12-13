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
export const BACKUP_PASSPHRASE_MIN_LENGTH = 12;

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

export interface BackupSecretsKdf {
  name: 'scrypt';
  N: number;
  r: number;
  p: number;
  /** Base64. */
  salt: string;
}

export interface SealedBackupSecrets {
  sealed: Buffer;
  kdf: BackupSecretsKdf;
  cipher: 'aes-256-gcm';
  contents: BackupSecretsContent[];
}

export class WrongPassphraseError extends Error {
  override name = 'WrongPassphraseError';
  constructor() {
    super('The passphrase does not open this backup.');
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

/** Seals the payload as `iv(12) || tag(16) || ciphertext` with a key derived from the passphrase. */
export async function sealBackupSecrets(
  payload: BackupSecretsPayload,
  passphrase: string,
  cost: { N: number; r: number; p: number } = DEFAULT_COST,
): Promise<SealedBackupSecrets> {
  if ([...passphrase].length < BACKUP_PASSPHRASE_MIN_LENGTH)
    throw new Error(
      `The backup passphrase must be at least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters.`,
    );
  const plain = payloadSchema.parse(payload);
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
    kdf,
    cipher: 'aes-256-gcm',
    contents: CONTENT_ORDER.filter((content) => plain[content] !== undefined),
  };
}

/**
 * Opens a sealed secrets entry. Throws WrongPassphraseError when the
 * passphrase (or the entry) does not authenticate; nothing is returned unless
 * the whole entry does.
 */
export async function openBackupSecrets(
  sealed: Buffer,
  passphrase: string,
  kdf: BackupSecretsKdf,
): Promise<BackupSecretsPayload> {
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
  const parsed = payloadSchema.safeParse(JSON.parse(plain.toString('utf8')));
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
