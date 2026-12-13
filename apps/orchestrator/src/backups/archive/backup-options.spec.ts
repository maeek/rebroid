import {
  BackupOptionsError,
  DEFAULT_BACKUP_OPTIONS,
  parseBackupOptions,
} from './backup-options';

describe('parseBackupOptions', () => {
  it('fills every option left out with its default', () => {
    expect(parseBackupOptions({})).toEqual({
      includeDeviceData: false,
      skipUserFiles: true,
      profiles: 'all',
      deviceIds: null,
      runningDevices: 'skip',
      includeApks: true,
      includeExternalAdbKey: false,
    });
    expect(parseBackupOptions(undefined)).toEqual(DEFAULT_BACKUP_OPTIONS);
  });

  it('keeps the options that were given', () => {
    const options = {
      includeDeviceData: true,
      skipUserFiles: false,
      profiles: 'active',
      deviceIds: ['device-a', 'device-b'],
      runningDevices: 'stop',
      includeApks: false,
      includeExternalAdbKey: true,
    };
    expect(parseBackupOptions(options)).toEqual(options);
  });

  it.each([
    ['a non-object', 'all'],
    ['an unknown option', { includeEverything: true }],
    ['a passphrase', { passphrase: 'correct horse battery' }],
    ['a wrong type', { includeDeviceData: 'yes' }],
    ['an unknown profile choice', { profiles: 'some' }],
    ['an unknown running device choice', { runningDevices: 'pause' }],
    ['an empty device ID', { deviceIds: [''] }],
    ['a repeated device ID', { deviceIds: ['device-a', 'device-a'] }],
  ])('rejects %s', (_label, input) => {
    expect(() => parseBackupOptions(input)).toThrow(BackupOptionsError);
  });
});
