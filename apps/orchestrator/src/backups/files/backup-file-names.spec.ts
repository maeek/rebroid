import { describe, it, expect } from 'vitest';
import { uploadedBackupFileName } from './backup-file-names';

const at = new Date('2026-12-13T04:05:06.789Z');

describe('backup file names', () => {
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
