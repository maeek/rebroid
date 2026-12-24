import { asRecord, isRecord } from '../common/object-record';
import {
  StoredFormatError,
  upgradeStoredFormat,
  type StoredFormatUpgrades,
} from '../common/stored-format';

/**
 * Settings files written before formats were recorded have none and are format 1.
 * Since format 2 the `apiKey` of an AI provider is sealed (`SealedSecret`).
 * Since format 3 a service has an `endpoint` only when somebody chose one. The
 * deployment names the others, so that a service it no longer has is not found here.
 */
export const currentSettingsFileFormat = 3;

/** The endpoints compose.yaml has given the services so far. Every save copied them into the file. */
const composeEndpoints: Record<string, string> = {
  ocr: 'http://ocr-sidecar:8100',
  firewall: '/run/rebroid-firewall/agent.sock',
};

const withoutComposeEndpoint = (name: string, service: unknown) => {
  const { endpoint, ...rest } = asRecord(service) ?? {};
  return endpoint === null || endpoint === composeEndpoints[name]
    ? rest
    : service;
};

/** Upgrades the settings file from format N to N + 1. */
const settingsFileUpgrades: StoredFormatUpgrades = {
  // Sealing needs the keyring, which reading does not: a restore reads the file of
  // another host. Plain keys stay readable here and are sealed when the app starts.
  1: (settings) => settings,
  2: (settings) => {
    const services = asRecord(settings.services);
    if (!services) return settings;
    return {
      ...settings,
      services: Object.fromEntries(
        Object.entries(services).map(([name, service]) => [
          name,
          withoutComposeEndpoint(name, service),
        ]),
      ),
    };
  },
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
