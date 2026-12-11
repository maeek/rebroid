import { ServiceUnavailableException } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { z } from 'zod';
import { workflowEncryptionKeys } from '../../database/workflow-keyring';
export const sealedSecretSchema = z.object({
  revision: z.string(),
  keyId: z.string(),
  nonce: z.string(),
  tag: z.string(),
  data: z.string(),
});
export type SealedSecret = z.infer<typeof sealedSecretSchema>;
function encryptionKeys() {
  const keys = workflowEncryptionKeys();
  if (!keys)
    throw new ServiceUnavailableException(
      'Configure the workflow input encryption key before using saved secrets.',
    );
  return keys.map((key) => Buffer.from(key, 'hex'));
}
const keyId = (key: Buffer) => createHash('sha256').update(key).digest('hex');
const aad = (context: readonly string[], revision: string) =>
  Buffer.from(JSON.stringify([...context, revision]));

export function sealSecret(
  context: readonly string[],
  value: string,
): SealedSecret {
  const [key] = encryptionKeys();
  const revision = randomUUID();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad(context, revision));
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    revision,
    keyId: keyId(key),
    nonce: nonce.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

export function openSecret(
  context: readonly string[],
  value: SealedSecret,
): string {
  const key = encryptionKeys().find((key) => keyId(key) === value.keyId);
  if (!key)
    throw new ServiceUnavailableException(
      'The saved workflow secret key is unavailable.',
    );
  try {
    const cipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(value.nonce, 'base64'),
    );
    cipher.setAAD(aad(context, value.revision));
    cipher.setAuthTag(Buffer.from(value.tag, 'base64'));
    return Buffer.concat([
      cipher.update(Buffer.from(value.data, 'base64')),
      cipher.final(),
    ]).toString('utf8');
  } catch {
    throw new ServiceUnavailableException(
      'The saved workflow secret could not be opened.',
    );
  }
}
