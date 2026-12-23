import {
  currentSettingsFileFormat,
  hasSealedAiProviderKey,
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
      /The settings file uses format 3, written by a newer Rebroid release/,
    );
    expect(() => readSettingsFile('[]')).toThrow('not a JSON object');
  });

  it('does not quote a damaged file, which may hold a plain API key', () => {
    expect(() => readSettingsFile('sk-private')).toThrow(
      /^The settings file is not valid JSON\.$/,
    );
  });
});

describe('hasSealedAiProviderKey', () => {
  const file = (apiKey: unknown) =>
    JSON.stringify({ aiProviders: [{ id: 'a', apiKey: null }, { apiKey }] });

  it('finds sealed keys only and refuses a damaged file', () => {
    expect(hasSealedAiProviderKey(file({ data: 'sealed' }))).toBe(true);
    expect(hasSealedAiProviderKey(file('plain'))).toBe(false);
    expect(hasSealedAiProviderKey('{}')).toBe(false);
    expect(() => hasSealedAiProviderKey('{')).toThrow('not valid JSON');
  });
});
