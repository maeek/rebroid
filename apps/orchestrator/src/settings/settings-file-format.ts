import { asRecord, isRecord } from '../common/object-record';
import {
  StoredFormatError,
  upgradeStoredFormat,
  type StoredFormatUpgrades,
} from '../common/stored-format';

/**
 * Settings files written before formats were recorded have none and are format 1.
 * Since format 2 the `apiKey` of an AI provider is sealed (`SealedSecret`).
 */
export const currentSettingsFileFormat = 2;

/** Upgrades the settings file from format N to N + 1. */
const settingsFileUpgrades: StoredFormatUpgrades = {
  // Sealing needs the keyring, which reading does not: a restore reads the file of
  // another host. Plain keys stay readable here and are sealed when the app starts.
  1: (settings) => settings,
};

const parseSettingsFile = (content: string) => {
  let stored: unknown;
  try {
    stored = JSON.parse(content);
  } catch {
    // The parser's own message quotes the file, which may hold a plain API key.
    throw new StoredFormatError('The settings file is not valid JSON.');
  }
  if (!isRecord(stored)) {
    throw new StoredFormatError('The settings file is not a JSON object.');
  }
  return stored;
};

/** Whether the file holds an API key that only the keyring opens. Throws when the file is damaged. */
export const hasSealedAiProviderKey = (content: string) => {
  const { aiProviders } = parseSettingsFile(content);
  return (
    Array.isArray(aiProviders) &&
    aiProviders.some((provider) => isRecord(asRecord(provider)?.apiKey))
  );
};

/** The file's settings, upgraded to the current format, without its format field. */
export const readSettingsFile = (content: string) => {
  const { formatVersion = 1, ...settings } = parseSettingsFile(content);
  return upgradeStoredFormat(
    settings,
    typeof formatVersion === 'number' ? formatVersion : Number.NaN,
    currentSettingsFileFormat,
    settingsFileUpgrades,
    'The settings file',
  );
};
