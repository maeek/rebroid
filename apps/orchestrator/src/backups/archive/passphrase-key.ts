import { backupPassphraseMinLength } from '@rebroid/core/contracts/backup-files';
import { randomBytes, scrypt } from 'node:crypto';
import { z } from 'zod';

export const BACKUP_PASSPHRASE_MIN_LENGTH = backupPassphraseMinLength;

/** The settings a key was derived with, as the manifest records them. */
export const passphraseKdfSchema = z.object({
  name: z.literal('scrypt'),
  N: z.number().int().positive(),
  r: z.number().int().positive(),
  p: z.number().int().positive(),
  /** Base64. */
  salt: z.base64().min(1),
});
export type PassphraseKdf = z.infer<typeof passphraseKdfSchema>;

export interface PassphraseKeyCost {
  N: number;
  r: number;
  p: number;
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

const DEFAULT_COST: PassphraseKeyCost = { N: 2 ** 17, r: 8, p: 1 };
const MAX_KDF_MEMORY = 256 * 1024 * 1024;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/** True for a passphrase that is set but shorter than the minimum. */
export function isTooShortBackupPassphrase(passphrase: string | undefined) {
  return (
    passphrase !== undefined &&
    passphrase !== '' &&
    [...passphrase].length < BACKUP_PASSPHRASE_MIN_LENGTH
  );
}

/** Derives a new backup's key from the passphrase, with a salt of its own. */
export async function newPassphraseKey(
  passphrase: string,
  cost: PassphraseKeyCost = DEFAULT_COST,
): Promise<{ key: Buffer; kdf: PassphraseKdf }> {
  if (isTooShortBackupPassphrase(passphrase))
    throw new Error(
      `The backup passphrase must be at least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters.`,
    );
  const kdf: PassphraseKdf = {
    name: 'scrypt',
    ...cost,
    salt: randomBytes(SALT_BYTES).toString('base64'),
  };
  return { key: await derivePassphraseKey(passphrase, kdf), kdf };
}

/** Derives the key again from the settings in a backup, which are not trusted. */
export function derivePassphraseKey(passphrase: string, kdf: PassphraseKdf) {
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
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      passphrase.normalize('NFC'),
      Buffer.from(kdf.salt, 'base64'),
      KEY_BYTES,
      { N, r, p, maxmem: MAX_KDF_MEMORY },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}
