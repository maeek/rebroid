import { describe, it, expect } from 'vitest';
import { openBackupSecrets } from './backup-secrets';
import {
  BACKUP_PASSPHRASE_MIN_LENGTH,
  PassphraseRequiredError,
  WrongPassphraseError,
} from './passphrase-key';
import { sealReleasedSecrets } from './testing/released-formats';

const passphrase = 'correct horse battery staple';
// Cheap key derivation keeps the tests fast; the default is covered once.
const testCost = { N: 2 ** 10, r: 8, p: 1 };

const sources = {
  workflowKeyring: 'aa'.repeat(32) + ',' + 'bb'.repeat(32),
  mfaKey: 'cc'.repeat(32),
  externalAdbKey: [
    { name: 'adbkey', contentBase64: 'cHJpdmF0ZQ==', mode: 0o600 },
    { name: 'adbkey.pub', contentBase64: 'cHVibGlj', mode: 0o644 },
  ],
};

function kdfOf(sealed: Awaited<ReturnType<typeof sealReleasedSecrets>>) {
  if (sealed.sealing.protection !== 'passphrase')
    throw new Error('Expected a passphrase-protected seal.');
  return sealed.sealing.kdf;
}

describe('backup secrets', () => {
  it('stores the secrets without protection when no passphrase is given', async () => {
    for (const none of [undefined, '']) {
      const sealed = await sealReleasedSecrets(
        { mfaKey: sources.mfaKey },
        none,
        testCost,
      );
      expect(sealed.sealing).toEqual({ protection: 'none' });
      expect(sealed.contents).toEqual(['mfaKey']);
      await expect(
        openBackupSecrets(sealed.sealed, undefined, sealed.sealing),
      ).resolves.toEqual({ mfaKey: sources.mfaKey });
      await expect(
        openBackupSecrets(sealed.sealed, 'ignored passphrase', sealed.sealing),
      ).resolves.toEqual({ mfaKey: sources.mfaKey });
    }
  });

  it('refuses an unprotected entry that is not a secrets payload', async () => {
    await expect(
      openBackupSecrets(Buffer.from('not json'), undefined, {
        protection: 'none',
      }),
    ).rejects.toThrow('not valid JSON');
    await expect(
      openBackupSecrets(Buffer.from('{"other":1}'), undefined, {
        protection: 'none',
      }),
    ).rejects.toThrow('unknown layout');
  });

  it('asks for the passphrase of a protected entry', async () => {
    const sealed = await sealReleasedSecrets(
      { mfaKey: sources.mfaKey },
      passphrase,
      testCost,
    );
    for (const none of [undefined, ''])
      await expect(
        openBackupSecrets(sealed.sealed, none, sealed.sealing),
      ).rejects.toThrow(PassphraseRequiredError);
  });

  it('seals with scrypt and AES-256-GCM, and opens with the passphrase', async () => {
    const sealed = await sealReleasedSecrets(sources, passphrase);

    expect(sealed.sealing).toEqual({
      protection: 'passphrase',
      cipher: 'aes-256-gcm',
      kdf: { name: 'scrypt', N: 2 ** 17, r: 8, p: 1, salt: expect.any(String) },
    });
    expect(Buffer.from(kdfOf(sealed).salt, 'base64')).toHaveLength(16);
    expect(sealed.sealed.includes(Buffer.from(sources.mfaKey))).toBe(false);
    await expect(
      openBackupSecrets(sealed.sealed, passphrase, sealed.sealing),
    ).resolves.toEqual(sources);
  });

  it('uses a fresh salt and IV for every seal', async () => {
    const payload = { mfaKey: sources.mfaKey };
    const first = await sealReleasedSecrets(payload, passphrase, testCost);
    const second = await sealReleasedSecrets(payload, passphrase, testCost);
    expect(kdfOf(first).salt).not.toBe(kdfOf(second).salt);
    expect(first.sealed.subarray(0, 12)).not.toEqual(
      second.sealed.subarray(0, 12),
    );
  });

  it('refuses to seal with a passphrase shorter than the minimum', async () => {
    expect(BACKUP_PASSPHRASE_MIN_LENGTH).toBe(12);
    await expect(
      sealReleasedSecrets({ mfaKey: sources.mfaKey }, 'eleven char', testCost),
    ).rejects.toThrow('at least 12 characters');
    await expect(
      sealReleasedSecrets({ mfaKey: sources.mfaKey }, 'twelve chars', testCost),
    ).resolves.toBeDefined();
  });

  it('reports a wrong passphrase without returning anything', async () => {
    const sealed = await sealReleasedSecrets(
      { mfaKey: sources.mfaKey },
      passphrase,
      testCost,
    );
    await expect(
      openBackupSecrets(sealed.sealed, 'not the passphrase', sealed.sealing),
    ).rejects.toThrow(WrongPassphraseError);
  });

  it('treats a tampered entry like a wrong passphrase', async () => {
    const sealed = await sealReleasedSecrets(
      { mfaKey: sources.mfaKey },
      passphrase,
      testCost,
    );
    const tampered = Buffer.from(sealed.sealed);
    tampered[tampered.length - 1] ^= 1;
    await expect(
      openBackupSecrets(tampered, passphrase, sealed.sealing),
    ).rejects.toThrow(WrongPassphraseError);
  });

  it('refuses key derivation settings that would exhaust memory', async () => {
    const sealed = await sealReleasedSecrets(
      { mfaKey: sources.mfaKey },
      passphrase,
      testCost,
    );
    await expect(
      openBackupSecrets(sealed.sealed, passphrase, {
        protection: 'passphrase',
        cipher: 'aes-256-gcm',
        kdf: { ...kdfOf(sealed), N: 2 ** 24 },
      }),
    ).rejects.toThrow('key derivation');
  });

  it('lists what it holds', async () => {
    const sealed = await sealReleasedSecrets(sources, passphrase, testCost);
    expect(sealed.contents).toEqual([
      'workflowKeyring',
      'mfaKey',
      'externalAdbKey',
    ]);
    await expect(
      openBackupSecrets(sealed.sealed, passphrase, sealed.sealing),
    ).resolves.toEqual(sources);
  });

  it('lists only the secrets this host has', async () => {
    const sealed = await sealReleasedSecrets(
      { mfaKey: sources.mfaKey },
      passphrase,
      testCost,
    );
    expect(sealed.contents).toEqual(['mfaKey']);
  });
});
