import { describe, it, expect, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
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

  it.each([
    ['ed25519', () => utils.generateKeyPairSync('ed25519', encryption)],
    [
      'ecdsa',
      () => utils.generateKeyPairSync('ecdsa', { bits: 256, ...encryption }),
    ],
    [
      'rsa',
      () => utils.generateKeyPairSync('rsa', { bits: 2048, ...encryption }),
    ],
  ])('decrypts %s to a key that signs as before', async (_label, generate) => {
    const pair = generate();
    const key = await keyOf(pair.private, 'open');
    const publicKey = utils.parseKey(pair.public);
    if (publicKey instanceof Error) throw publicKey;

    expect(key.type).toBe(publicKey.type);
    expect(key.getPublicSSH()).toEqual(publicKey.getPublicSSH());
    const data = Buffer.from('data');
    expect(publicKey.verify(data, key.sign(data))).toBe(true);
  });

  it('says when the passphrase is missing or wrong', async () => {
    const older = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({
        type: 'pkcs1',
        format: 'pem',
        cipher: 'aes-128-cbc',
        passphrase: 'open',
      })
      .toString();

    expect((await keyOf(older, 'open')).type).toBe('ssh-rsa');
    for (const key of [encrypted, older]) {
      expect(await read(key)).toBe('passphrase');
      expect(await read(key, 'wrong')).toBe('passphrase');
    }
  });

  it('never starts on a key that asks for too many rounds', async () => {
    const parse = vi.spyOn(utils, 'parseKey');

    const { bcryptRounds } = decryptionLimits;
    expect(await read(withRounds(bcryptRounds + 1), 'open')).toBe('key');
    expect(await read(withRounds(0xffffffff), 'open')).toBe('key');

    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });

  it('gives up on a slow key without holding up anything else', async () => {
    const slow = withRounds(decryptionLimits.bcryptRounds);
    const loop = monitorEventLoopDelay({ resolution: 5 });
    loop.enable();

    expect(await read(slow, 'open', 500)).toBe('key');

    loop.disable();
    expect(loop.max / 1e6).toBeLessThan(300);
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

  it('takes no rsa key that is slow to sign with', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = privateKey.export({ format: 'jwk' });
    const mpint = (value: Buffer) => {
      const bytes = Buffer.concat([Buffer.from([0]), value]);
      const length = Buffer.alloc(4);
      length.writeUInt32BE(bytes.length);
      return Buffer.concat([length, bytes]);
    };
    const string = (value: string | Buffer) => {
      const bytes = Buffer.from(value as string);
      const length = Buffer.alloc(4);
      length.writeUInt32BE(bytes.length);
      return Buffer.concat([length, bytes]);
    };
    const number = (name: 'n' | 'd' | 'qi' | 'q') =>
      mpint(Buffer.from(jwk[name] as string, 'base64url'));
    const p = Buffer.from(jwk.p as string, 'base64url');
    const e = Buffer.from(jwk.e as string, 'base64url');
    const keyWith = (numbers: { p?: Buffer; e?: Buffer }) =>
      [
        header,
        Buffer.concat([
          Buffer.from('openssh-key-v1\0'),
          string('none'),
          string('none'),
          string(''),
          Buffer.from([0, 0, 0, 1]),
          string(string('ssh-rsa')),
          string(
            Buffer.concat([
              Buffer.alloc(8, 1),
              string('ssh-rsa'),
              number('n'),
              mpint(numbers.e ?? e),
              number('d'),
              number('qi'),
              mpint(numbers.p ?? p),
              number('q'),
              string('comment'),
            ]),
          ),
        ]).toString('base64'),
        footer,
      ].join('\n');

    expect((await keyOf(keyWith({}))).type).toBe('ssh-rsa');
    expect(await read(keyWith({ p: Buffer.alloc(4_000, 0xff) }))).toBe('key');
    expect(await read(keyWith({ e: Buffer.alloc(9, 0xff) }))).toBe('key');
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
