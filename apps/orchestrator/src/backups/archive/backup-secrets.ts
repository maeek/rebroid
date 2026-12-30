import { createDecipheriv } from 'node:crypto';
import { z } from 'zod';
import {
  derivePassphraseKey,
  PassphraseRequiredError,
  WrongPassphraseError,
  type PassphraseKdf,
} from './passphrase-key';

/** The archive entry that holds the keys. Released archives use the name, so it must not change. */
export const BACKUP_SECRETS_ENTRY = 'secrets.sealed';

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

/**
 * How the entry itself is stored. Formats 1 and 2 seal it with the passphrase.
 * Format 3 stores plain JSON, encrypted with everything else if there is a passphrase.
 */
export type BackupSecretsSealing =
  | { protection: 'passphrase'; kdf: PassphraseKdf; cipher: 'aes-256-gcm' }
  | { protection: 'none' };

const IV_BYTES = 12;
const TAG_BYTES = 16;
const AAD = Buffer.from('rebroid-backup-secrets/1');
export const BACKUP_SECRETS_CONTENTS = [
  'workflowKeyring',
  'mfaKey',
  'externalAdbKey',
] as const satisfies readonly BackupSecretsContent[];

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

/** The entry's content, and which keys it holds. */
export function serializeBackupSecrets(payload: BackupSecretsPayload) {
  const plain = payloadSchema.parse(payload);
  return {
    content: Buffer.from(JSON.stringify(plain), 'utf8'),
    contents: BACKUP_SECRETS_CONTENTS.filter(
      (content) => plain[content] !== undefined,
    ),
  };
}

/**
 * Opens a secrets entry. For a sealed entry, throws PassphraseRequiredError
 * without a passphrase and WrongPassphraseError when the passphrase (or the
 * entry) does not authenticate; nothing is returned unless the whole entry
 * does. An entry that is not sealed ignores the passphrase.
 */
export async function openBackupSecrets(
  sealed: Buffer,
  passphrase: string | undefined,
  sealing: BackupSecretsSealing,
): Promise<BackupSecretsPayload> {
  if (sealing.protection === 'none') return parsePayload(sealed);
  if (!passphrase) throw new PassphraseRequiredError();
  if (sealed.length < IV_BYTES + TAG_BYTES)
    throw new Error('The sealed secrets entry is truncated.');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    await derivePassphraseKey(passphrase, sealing.kdf),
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
