import { describe, it, expect } from 'vitest';
import { DEFAULT_BACKUP_OPTIONS } from './backup-options';
import { BackupArchiveError } from './backup-archive-error';
import { checkBackupCompatibility } from './manifest';
import {
  manifestJson,
  readPlainManifest,
  releasedManifest,
} from './testing/released-formats';

const sha = (char: string) => char.repeat(64);

function manifestInput(): Parameters<typeof releasedManifest>[0] {
  return {
    rebroidVersion: 'v0.8.0',
    createdAt: '2026-12-13T10:00:00.000Z',
    web: { schemaVersion: 7 },
    orchestrator: { migrations: ['Initial1800000000000', 'AddX1800000001000'] },
    options: { ...DEFAULT_BACKUP_OPTIONS, includeDeviceData: true },
    secrets: {
      entry: 'secrets.sealed',
      protection: 'passphrase',
      contents: ['workflowKeyring', 'mfaKey'],
      kdf: {
        name: 'scrypt',
        N: 2 ** 17,
        r: 8,
        p: 1,
        salt: 'c2FsdHNhbHRzYWx0c2FsdA==',
      },
      cipher: 'aes-256-gcm',
    },
    entries: [
      {
        name: 'web/web.sqlite',
        sha256: sha('1'),
        sizeBytes: 4096,
        compression: 'deflate',
      },
      {
        name: 'secrets.sealed',
        sha256: sha('2'),
        sizeBytes: 120,
        compression: 'store',
      },
      {
        name: `apks/${sha('3')}.apk`,
        sha256: sha('3'),
        sizeBytes: 1000,
        compression: 'store',
      },
      {
        name: 'volumes/0.tar.zst',
        sha256: sha('4'),
        sizeBytes: 5_000_000_000,
        compression: 'store',
      },
    ],
    apks: [
      { sha256: sha('3'), entry: `apks/${sha('3')}.apk`, sizeBytes: 1000 },
    ],
    volumes: [
      {
        entry: 'volumes/0.tar.zst',
        applicationId: 'device-a',
        applicationName: 'Game phone',
        profiles: ['default', 'work'],
        sizeBytes: 5_000_000_000,
      },
    ],
    skippedDevices: [
      {
        applicationId: 'device-b',
        name: 'Test phone',
        reason: 'running',
        message: 'The device was running.',
      },
    ],
  };
}

function roundTrip(edit: (manifest: Record<string, any>) => void) {
  const manifest = JSON.parse(
    manifestJson(releasedManifest(manifestInput())).toString(),
  );
  edit(manifest);
  return () => readPlainManifest(Buffer.from(JSON.stringify(manifest)));
}

function expectArchiveError(read: () => unknown, code: string) {
  try {
    read();
  } catch (error) {
    expect(error).toBeInstanceOf(BackupArchiveError);
    expect((error as BackupArchiveError).code).toBe(code);
    return;
  }
  throw new Error('Expected the manifest to be rejected.');
}

describe('backup manifest', () => {
  it('reads back a written format version 1 manifest', () => {
    const written = releasedManifest(manifestInput());
    expect(written).toEqual({
      format: 'rebroid-backup',
      formatVersion: 1,
      ...manifestInput(),
    });
    expect(readPlainManifest(manifestJson(written))).toEqual({
      ...written,
      encrypted: false,
      buildFiles: [],
      definitions: { files: [], gaps: [] },
    });
  });

  it('reads a version 1 manifest without protection as passphrase-protected', () => {
    const read = roundTrip((manifest) => {
      delete manifest.secrets.protection;
    })();
    expect(read.formatVersion).toBe(1);
    expect(read.secrets.protection).toBe('passphrase');
  });

  it('writes and reads unprotected secrets as format version 2', () => {
    const input = manifestInput();
    input.secrets = {
      entry: 'secrets.sealed',
      contents: ['mfaKey'],
      protection: 'none',
    };
    const written = releasedManifest(input);
    expect(written.formatVersion).toBe(2);
    const json = JSON.parse(manifestJson(written).toString());
    expect(json.secrets).toEqual({
      entry: 'secrets.sealed',
      contents: ['mfaKey'],
      protection: 'none',
    });
    expect(readPlainManifest(manifestJson(written))).toEqual({
      ...written,
      encrypted: false,
      buildFiles: [],
      definitions: { files: [], gaps: [] },
    });
  });

  it('reads a passphrase-protected format version 2 manifest', () => {
    const read = roundTrip((manifest) => (manifest.formatVersion = 2))();
    expect(read.secrets.protection).toBe('passphrase');
  });

  it.each([
    [
      'unprotected secrets in format version 1',
      (m: any) => (m.secrets = { ...m.secrets, protection: 'none' }),
    ],
    [
      'an unknown protection',
      (m: any) => {
        m.formatVersion = 2;
        m.secrets.protection = 'rot13';
      },
    ],
    [
      'passphrase protection without key derivation',
      (m: any) => {
        m.formatVersion = 2;
        delete m.secrets.kdf;
      },
    ],
  ])('rejects %s', (_label, edit) => {
    expectArchiveError(roundTrip(edit), 'archive_invalid');
  });

  it('fills options that an older version 1 manifest did not record', () => {
    const read = roundTrip((manifest) => {
      delete manifest.options.includeExternalAdbKey;
    })();
    expect(read.options.includeExternalAdbKey).toBe(false);
  });

  it.each([
    ['another format', (m: any) => (m.format = 'some-backup')],
    ['no format version', (m: any) => delete m.formatVersion],
  ])('rejects %s as an unknown format', (_label, edit) => {
    expectArchiveError(roundTrip(edit), 'unknown_format');
  });

  it('names the release that a newer format needs', () => {
    const read = roundTrip((manifest) => {
      // Of a format this code does not know, only the first fields are certain.
      for (const key of Object.keys(manifest)) delete manifest[key];
      Object.assign(manifest, {
        format: 'rebroid-backup',
        formatVersion: 4,
        rebroidVersion: 'v3.0.0',
      });
    });
    expectArchiveError(read, 'format_newer');
    expect(read).toThrow('Update Rebroid to v3.0.0 or later');
  });

  it('rejects text that is not JSON', () => {
    expectArchiveError(
      () => readPlainManifest(Buffer.from('{ not json')),
      'archive_invalid',
    );
  });

  it.each([
    ['a missing field', (m: any) => delete m.web],
    ['a malformed checksum', (m: any) => (m.entries[0].sha256 = 'abc')],
    [
      'an entry outside the archive',
      (m: any) => (m.entries[0].name = '../web.sqlite'),
    ],
    ['an absolute entry name', (m: any) => (m.entries[0].name = '/web.sqlite')],
    ['a repeated entry', (m: any) => m.entries.push({ ...m.entries[0] })],
    [
      'the manifest listed as an entry',
      (m: any) => (m.entries[0].name = 'manifest.json'),
    ],
    ['a missing secrets entry', (m: any) => m.entries.splice(1, 1)],
    ['a missing APK entry', (m: any) => m.entries.splice(2, 1)],
    ['a missing volume entry', (m: any) => m.entries.splice(3, 1)],
    [
      'an APK whose entry checksum differs',
      (m: any) => (m.apks[0].sha256 = sha('5')),
    ],
    ['a volume without profiles', (m: any) => (m.volumes[0].profiles = [])],
    [
      'an unknown skip reason',
      (m: any) => (m.skippedDevices[0].reason = 'bored'),
    ],
  ])('rejects %s', (_label, edit) => {
    expectArchiveError(roundTrip(edit), 'archive_invalid');
  });
});

describe('checkBackupCompatibility', () => {
  const manifest = readPlainManifest(
    manifestJson(releasedManifest(manifestInput())),
  );

  it('accepts a backup made by this version', () => {
    expect(
      checkBackupCompatibility(manifest, {
        webSchemaVersion: 7,
        orchestratorMigrations: ['Initial1800000000000', 'AddX1800000001000'],
      }),
    ).toEqual({ ok: true });
  });

  it('accepts a backup made by an older version', () => {
    expect(
      checkBackupCompatibility(manifest, {
        webSchemaVersion: 9,
        orchestratorMigrations: [
          'Initial1800000000000',
          'AddX1800000001000',
          'AddY1800000002000',
        ],
      }),
    ).toEqual({ ok: true });
  });

  it('refuses a web schema this build does not know', () => {
    expect(
      checkBackupCompatibility(manifest, {
        webSchemaVersion: 6,
        orchestratorMigrations: ['Initial1800000000000', 'AddX1800000001000'],
      }),
    ).toEqual({
      ok: false,
      reason: 'web_schema_newer',
      requiredVersion: 'v0.8.0',
      detail: expect.stringContaining('7'),
    });
  });

  it('refuses an orchestrator migration this build does not know', () => {
    expect(
      checkBackupCompatibility(manifest, {
        webSchemaVersion: 7,
        orchestratorMigrations: ['Initial1800000000000'],
      }),
    ).toEqual({
      ok: false,
      reason: 'orchestrator_migration_unknown',
      requiredVersion: 'v0.8.0',
      detail: expect.stringContaining('AddX1800000001000'),
    });
  });
});
