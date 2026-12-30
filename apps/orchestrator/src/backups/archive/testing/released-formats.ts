import { createCipheriv, randomBytes } from 'node:crypto';
import {
  serializeBackupSecrets,
  type BackupSecretsPayload,
  type BackupSecretsSealing,
} from '../backup-secrets';
import { readBackupDescription, type BackupManifest } from '../manifest';
import { newPassphraseKey, type PassphraseKeyCost } from '../passphrase-key';

/** What a manifest of format 1 or 2 holds. */
type ReleasedManifestFields = Omit<
  BackupManifest,
  'format' | 'formatVersion' | 'encrypted' | 'buildFiles' | 'definitions'
>;

/** The manifest that releases up to v1.0.0 wrote: format 2 without a passphrase, and 1 with one. */
export const releasedManifest = (fields: ReleasedManifestFields) => ({
  format: 'rebroid-backup' as const,
  formatVersion: fields.secrets.protection === 'none' ? 2 : 1,
  ...fields,
});

export const manifestJson = (manifest: unknown) =>
  Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);

/** The manifest of a backup that is not encrypted. */
export const readPlainManifest = (json: Buffer): BackupManifest => {
  const description = readBackupDescription(json);
  if (description.encrypted) throw new Error('The backup is encrypted.');
  return description.manifest;
};

/** Seals the keys the way releases up to v1.0.0 did: `iv(12) || tag(16) || ciphertext`. */
export async function sealReleasedSecrets(
  payload: BackupSecretsPayload,
  passphrase: string | undefined,
  cost?: PassphraseKeyCost,
): Promise<{
  sealed: Buffer;
  sealing: BackupSecretsSealing;
  contents: BackupManifest['secrets']['contents'];
}> {
  const { content, contents } = serializeBackupSecrets(payload);
  if (!passphrase)
    return { sealed: content, sealing: { protection: 'none' }, contents };
  const { key, kdf } = await newPassphraseKey(passphrase, cost);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('rebroid-backup-secrets/1'));
  const ciphertext = Buffer.concat([cipher.update(content), cipher.final()]);
  return {
    sealed: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]),
    sealing: { protection: 'passphrase', kdf, cipher: 'aes-256-gcm' },
    contents,
  };
}
