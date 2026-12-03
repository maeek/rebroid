import { ServiceUnavailableException } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from 'node:crypto';
export type SealedSecret = {
  revision: string;
  keyId: string;
  nonce: string;
  tag: string;
  data: string;
};
function encryptionKeys() {
  const values = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS?.split(',').map(
    (s) => s.trim(),
  );
  if (!values?.length || values.some((k) => !/^[a-fA-F0-9]{64}$/.test(k)))
    throw new ServiceUnavailableException(
      'Configure the workflow input encryption key before using saved secrets.',
    );
  return values.map((k) => Buffer.from(k, 'hex'));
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
