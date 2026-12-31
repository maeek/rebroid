import { describe, it, expect } from 'vitest';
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

  it.each([
    ['ocr', 'http://ocr-sidecar:8100'],
    ['firewall', '/run/rebroid-firewall/agent.sock'],
  ])(
    'forgets the Compose endpoint of %s and keeps a chosen one',
    (name, own) => {
      const services = (endpoint: string | null, formatVersion: number) =>
        readSettingsFile(
          JSON.stringify({
            formatVersion,
            services: { [name]: { endpoint, timeoutMs: 5000 } },
          }),
        ).services;
      expect(services(own, 2)).toEqual({ [name]: { timeoutMs: 5000 } });
      expect(services(null, 2)).toEqual({ [name]: { timeoutMs: 5000 } });
      expect(services('/chosen', 2)).toEqual({
        [name]: { endpoint: '/chosen', timeoutMs: 5000 },
      });
      // From format 3 on, a stored endpoint is always a chosen one.
      expect(services(own, 3)).toEqual({
        [name]: { endpoint: own, timeoutMs: 5000 },
      });
    },
  );

  it('refuses a file from a newer release or one that is not an object', () => {
    expect(() =>
      readSettingsFile(
        JSON.stringify({ formatVersion: currentSettingsFileFormat + 1 }),
      ),
    ).toThrow(
      /The settings file uses format 4, written by a newer Rebroid release/,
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
