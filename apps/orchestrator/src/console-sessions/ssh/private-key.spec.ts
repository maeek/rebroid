import { describe, it, expect, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { utils } from 'ssh2';
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values';
import { decryptionLimits } from './key-decryption';
import { readPrivateKey } from './private-key';

const header = '-----BEGIN OPENSSH PRIVATE KEY-----';
const footer = '-----END OPENSSH PRIVATE KEY-----';

describe('readPrivateKey', () => {
  const read = (text: string, passphrase?: string, ms?: number) =>
    readPrivateKey(text, passphrase, {
      signal: new AbortController().signal,
      ms,
    });
  /** The key, which has to be one. */
  const keyOf = async (text: string, passphrase?: string) => {
    const key = await read(text, passphrase);
    if (typeof key === 'string') throw new Error(`It is no key: ${key}`);
    return key;
  };

  const encryption = { passphrase: 'open', cipher: 'aes256-ctr', rounds: 1 };
  const encrypted = utils.generateKeyPairSync('ed25519', encryption).private;

  /** The key, as if it asked for this many rounds. */
  const withRounds = (rounds: number) => {
    const body = Buffer.from(
      encrypted.replace(header, '').replace(footer, ''),
      'base64',
    );
    // The magic, then cipher, `bcrypt` and the options: a salt and the rounds.
    let at = 15;
    at += 4 + body.readUInt32BE(at);
    at += 4 + body.readUInt32BE(at);
    at += 4;
    at += 4 + body.readUInt32BE(at);
    expect(body.readUInt32BE(at)).toBe(1);
    body.writeUInt32BE(rounds, at);
    return `${header}\n${body.toString('base64')}\n${footer}\n`;
  };

  it.each([
    ['ed25519', utils.generateKeyPairSync('ed25519').private],
    ['ecdsa', utils.generateKeyPairSync('ecdsa', { bits: 256 }).private],
    ['rsa', utils.generateKeyPairSync('rsa', { bits: 2048 }).private],
    [
      'an older rsa',
      generateKeyPairSync('rsa', { modulusLength: 2048 })
        .privateKey.export({ type: 'pkcs1', format: 'pem' })
        .toString(),
    ],
  ])('reads %s', async (_label, key) => {
    expect((await keyOf(`\n${key}\n`)).isPrivateKey()).toBe(true);
  });

  it('never starts on a key that asks for too many rounds', async () => {
    const parse = vi.spyOn(utils, 'parseKey');

    const { bcryptRounds } = decryptionLimits;
    expect(await read(withRounds(bcryptRounds + 1), 'open')).toBe('key');
    expect(await read(withRounds(0xffffffff), 'open')).toBe('key');

    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });

  it('stops with the session, also while it waits for its turn', async () => {
    const slow = withRounds(decryptionLimits.bcryptRounds);
    const session = new AbortController();
    const reads = Array.from({ length: decryptionLimits.workers + 1 }, () =>
      readPrivateKey(slow, 'open', { signal: session.signal }),
    );

    session.abort('revoked');

    for (const outcome of await Promise.allSettled(reads)) {
      expect(outcome).toEqual({ status: 'rejected', reason: 'revoked' });
    }
    // The threads are gone, so the next key gets its turn.
    expect((await keyOf(encrypted, 'open')).type).toBe('ssh-ed25519');
  });

  it.each([
    ['nothing', ''],
    ['something else', 'not a key'],
    ['a public key', utils.generateKeyPairSync('ed25519').public],
    ['a key cut short', `${header}\nb3BlbnNzaC1rZXktdjEA\n${footer}`],
    ['more than a key', 'x'.repeat(remoteDesktopLimits.privateKey + 1)],
  ])('refuses %s', async (_label, text) => {
    expect(await read(text)).toBe('key');
  });
});
