import { DEFAULT_BACKUP_OPTIONS } from './backup-options';
import {
  BACKUP_PASSPHRASE_MIN_LENGTH,
  backupSecretsPayload,
  openBackupSecrets,
  sealBackupSecrets,
  WrongPassphraseError,
} from './backup-secrets';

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

describe('backup secrets', () => {
  it('seals with scrypt and AES-256-GCM, and opens with the passphrase', async () => {
    const payload = backupSecretsPayload(sources, {
      ...DEFAULT_BACKUP_OPTIONS,
      includeExternalAdbKey: true,
    });
    const sealed = await sealBackupSecrets(payload, passphrase);

    expect(sealed.cipher).toBe('aes-256-gcm');
    expect(sealed.kdf).toEqual({
      name: 'scrypt',
      N: 2 ** 17,
      r: 8,
      p: 1,
      salt: expect.any(String),
    });
    expect(Buffer.from(sealed.kdf.salt, 'base64')).toHaveLength(16);
    expect(sealed.sealed.includes(Buffer.from(sources.mfaKey))).toBe(false);
    await expect(
      openBackupSecrets(sealed.sealed, passphrase, sealed.kdf),
    ).resolves.toEqual(sources);
  });

  it('uses a fresh salt and IV for every seal', async () => {
    const payload = { mfaKey: sources.mfaKey };
    const first = await sealBackupSecrets(payload, passphrase, testCost);
    const second = await sealBackupSecrets(payload, passphrase, testCost);
    expect(first.kdf.salt).not.toBe(second.kdf.salt);
    expect(first.sealed.subarray(0, 12)).not.toEqual(
      second.sealed.subarray(0, 12),
    );
  });

  it('refuses to seal with a passphrase shorter than the minimum', async () => {
    expect(BACKUP_PASSPHRASE_MIN_LENGTH).toBe(12);
    await expect(
      sealBackupSecrets({ mfaKey: sources.mfaKey }, 'eleven char', testCost),
    ).rejects.toThrow('at least 12 characters');
    await expect(
      sealBackupSecrets({ mfaKey: sources.mfaKey }, 'twelve chars', testCost),
    ).resolves.toBeDefined();
  });

  it('reports a wrong passphrase without returning anything', async () => {
    const sealed = await sealBackupSecrets(
      { mfaKey: sources.mfaKey },
      passphrase,
      testCost,
    );
    await expect(
      openBackupSecrets(sealed.sealed, 'not the passphrase', sealed.kdf),
    ).rejects.toThrow(WrongPassphraseError);
  });

  it('treats a tampered entry like a wrong passphrase', async () => {
    const sealed = await sealBackupSecrets(
      { mfaKey: sources.mfaKey },
      passphrase,
      testCost,
    );
    const tampered = Buffer.from(sealed.sealed);
    tampered[tampered.length - 1] ^= 1;
    await expect(
      openBackupSecrets(tampered, passphrase, sealed.kdf),
    ).rejects.toThrow(WrongPassphraseError);
  });

  it('refuses key derivation settings that would exhaust memory', async () => {
    const sealed = await sealBackupSecrets(
      { mfaKey: sources.mfaKey },
      passphrase,
      testCost,
    );
    await expect(
      openBackupSecrets(sealed.sealed, passphrase, {
        ...sealed.kdf,
        N: 2 ** 24,
      }),
    ).rejects.toThrow('key derivation');
  });

  it.each([
    [
      'leaves the external ADB key out by default',
      DEFAULT_BACKUP_OPTIONS,
      ['workflowKeyring', 'mfaKey'],
    ],
    [
      'includes the external ADB key when asked',
      { ...DEFAULT_BACKUP_OPTIONS, includeExternalAdbKey: true },
      ['workflowKeyring', 'mfaKey', 'externalAdbKey'],
    ],
  ])('%s and lists the contents', async (_label, options, contents) => {
    const payload = backupSecretsPayload(sources, options);
    const sealed = await sealBackupSecrets(payload, passphrase, testCost);
    expect(sealed.contents).toEqual(contents);
    const opened = await openBackupSecrets(
      sealed.sealed,
      passphrase,
      sealed.kdf,
    );
    expect(Object.keys(opened).sort()).toEqual([...contents].sort());
  });

  it('lists only the secrets this host has', async () => {
    const payload = backupSecretsPayload(
      { mfaKey: sources.mfaKey, externalAdbKey: [] },
      { ...DEFAULT_BACKUP_OPTIONS, includeExternalAdbKey: true },
    );
    const sealed = await sealBackupSecrets(payload, passphrase, testCost);
    expect(sealed.contents).toEqual(['mfaKey']);
  });
});
