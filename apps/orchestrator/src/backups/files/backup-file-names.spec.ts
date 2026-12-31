import { describe, it, expect } from 'vitest';
import {
  backupFileName,
  isBackupFileName,
  uploadedBackupFileName,
} from './backup-file-names';

const at = new Date('2026-12-13T04:05:06.789Z');

describe('backup file names', () => {
  it('accepts only finished backup names', () => {
    expect(isBackupFileName('rebroid-backup-20261213T040506Z.zip')).toBe(true);
    expect(isBackupFileName('rebroid-backup-20261213T040506Z-2.zip')).toBe(
      true,
    );
    for (const name of [
      'rebroid-backup-20261213T040506Z.zip.partial',
      '../rebroid-backup-20261213T040506Z.zip',
      'rebroid-backup-2026-12-13.zip',
      'restore-pending.json',
      '',
    ])
      expect(isBackupFileName(name)).toBe(false);
  });

  it('names a backup after its UTC creation time, with a suffix when taken', () => {
    expect(backupFileName(at)).toBe('rebroid-backup-20261213T040506Z.zip');
    expect(backupFileName(at, 3)).toBe('rebroid-backup-20261213T040506Z-3.zip');
  });

  it('keeps an uploaded name that matches the pattern and is free', () => {
    expect(
      uploadedBackupFileName(
        'rebroid-backup-20250101T000000Z.zip',
        at,
        () => false,
      ),
    ).toBe('rebroid-backup-20250101T000000Z.zip');
  });

  it('renames an upload with another name after the upload time', () => {
    expect(uploadedBackupFileName('my backup.zip', at, () => false)).toBe(
      'rebroid-backup-20261213T040506Z.zip',
    );
    expect(uploadedBackupFileName(undefined, at, () => false)).toBe(
      'rebroid-backup-20261213T040506Z.zip',
    );
    expect(
      uploadedBackupFileName(
        'C:\\Users\\me\\rebroid-backup-20250101T000000Z.zip',
        at,
        () => false,
      ),
    ).toBe('rebroid-backup-20261213T040506Z.zip');
  });

  it('adds a suffix when the name is taken', () => {
    const taken = new Set([
      'rebroid-backup-20250101T000000Z.zip',
      'rebroid-backup-20261213T040506Z.zip',
      'rebroid-backup-20261213T040506Z-2.zip',
    ]);
    expect(
      uploadedBackupFileName(
        'rebroid-backup-20250101T000000Z.zip',
        at,
        (name) => taken.has(name),
      ),
    ).toBe('rebroid-backup-20261213T040506Z-3.zip');
  });
});
