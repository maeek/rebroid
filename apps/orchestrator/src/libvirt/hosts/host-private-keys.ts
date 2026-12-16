import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import {
  openSecret,
  sealSecret,
  sealedSecretSchema,
} from '../../automations/definition/secret-envelope';

/** The private key cannot be opened: the keyring is missing, lacks the key, or the record is damaged. */
export class HostKeyUnavailableError extends Error {
  override name = 'HostKeyUnavailableError';

  constructor() {
    super('The private key of a remote host cannot be opened.');
  }
}

const sshString = (value: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(value.length);
  return Buffer.concat([length, value]);
};

const uint32 = (value: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
};

const publicBlob = (raw: Buffer) =>
  Buffer.concat([sshString(Buffer.from('ssh-ed25519')), sshString(raw)]);

/**
 * An unencrypted OpenSSH private key (`BEGIN OPENSSH PRIVATE KEY`), the format
 * the SSH library reads for Ed25519: Node exports PKCS#8, which it does not.
 */
const openSshPrivateKey = (privateKey: KeyObject): string => {
  const jwk = privateKey.export({ format: 'jwk' });
  const seed = Buffer.from(jwk.d as string, 'base64url');
  const raw = Buffer.from(jwk.x as string, 'base64url');
  const check = randomBytes(4);
  const body = Buffer.concat([
    check,
    check,
    sshString(Buffer.from('ssh-ed25519')),
    sshString(raw),
    sshString(Buffer.concat([seed, raw])),
    sshString(Buffer.alloc(0)),
  ]);
  const padding = Buffer.from(
    Array.from({ length: (8 - (body.length % 8)) % 8 }, (_, i) => i + 1),
  );
  const none = sshString(Buffer.from('none'));
  const key = Buffer.concat([
    Buffer.from('openssh-key-v1\0'),
    none,
    none,
    sshString(Buffer.alloc(0)),
    uint32(1),
    sshString(publicBlob(raw)),
    sshString(Buffer.concat([body, padding])),
  ]);
  const lines = key.toString('base64').match(/.{1,70}/g) ?? [];
  return [
    '-----BEGIN OPENSSH PRIVATE KEY-----',
    ...lines,
    '-----END OPENSSH PRIVATE KEY-----',
    '',
  ].join('\n');
};

/** The OpenSSH public key line (`ssh-ed25519 AAAA...`) of an Ed25519 key. */
const openSshPublicKey = (publicKey: KeyObject): string => {
  const raw = Buffer.from(
    publicKey.export({ format: 'jwk' }).x as string,
    'base64url',
  );
  return `ssh-ed25519 ${publicBlob(raw).toString('base64')}`;
};

const context = (hostId: string) => ['libvirt-host', hostId, 'ssh-private-key'];

/**
 * Generates host keys and keeps their private halves sealed with the
 * orchestrator keyring that workflow secrets use. A private key exists in
 * plain form only inside `open`'s result, which the caller passes straight to
 * the SSH transport.
 */
@Injectable()
export class HostPrivateKeys {
  /** A new Ed25519 key pair: the public line and the sealed private key (JSON). */
  generate(hostId: string): { publicKey: string; sealed: string } {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const pem = openSshPrivateKey(privateKey);
    try {
      return {
        publicKey: openSshPublicKey(publicKey),
        sealed: JSON.stringify(sealSecret(context(hostId), pem)),
      };
    } catch {
      // No usable keyring: nothing is stored and the caller answers 503.
      throw new ServiceUnavailableException({
        code: 'host_key_unavailable',
        message:
          'The encryption keyring is unavailable, so a host key cannot be stored.',
      });
    }
  }

  /** The private key as PEM. Throws `HostKeyUnavailableError`, never carrying key or keyring detail. */
  open(hostId: string, sealed: string | null): string {
    try {
      if (sealed === null) throw new HostKeyUnavailableError();
      const envelope = sealedSecretSchema.parse(JSON.parse(sealed));
      const pem = openSecret(context(hostId), envelope);
      if (!pem.startsWith('-----BEGIN OPENSSH PRIVATE KEY-----')) {
        throw new HostKeyUnavailableError();
      }
      return pem;
    } catch {
      throw new HostKeyUnavailableError();
    }
  }
}
