import {
  currentSettingsFileFormat,
  readSettingsFile,
} from './settings-file-format';

describe('readSettingsFile', () => {
  it('reads files with and without a format and drops the format field', () => {
    expect(readSettingsFile('{"logLevel":"debug"}')).toEqual({
      logLevel: 'debug',
    });
    expect(
      readSettingsFile(
        JSON.stringify({
          formatVersion: currentSettingsFileFormat,
          logLevel: 'warn',
        }),
      ),
    ).toEqual({ logLevel: 'warn' });
  });

  it('refuses a file from a newer release or one that is not an object', () => {
    expect(() =>
      readSettingsFile(
        JSON.stringify({ formatVersion: currentSettingsFileFormat + 1 }),
      ),
    ).toThrow(
      /The settings file uses format 2, written by a newer Rebroid release/,
    );
    expect(() => readSettingsFile('[]')).toThrow('not a JSON object');
  });
});
