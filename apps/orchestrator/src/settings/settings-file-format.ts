import { isRecord } from '../common/object-record';
import {
  StoredFormatError,
  upgradeStoredFormat,
  type StoredFormatUpgrades,
} from '../common/stored-format';

/** Settings files written before formats were recorded have none and are format 1. */
export const currentSettingsFileFormat = 1;

/** Upgrades the settings file from format N to N + 1. */
const settingsFileUpgrades: StoredFormatUpgrades = {};

/** The file's settings, upgraded to the current format, without its format field. */
export const readSettingsFile = (content: string) => {
  const stored: unknown = JSON.parse(content);
  if (!isRecord(stored)) {
    throw new StoredFormatError('The settings file is not a JSON object.');
  }
  const { formatVersion = 1, ...settings } = stored;
  return upgradeStoredFormat(
    settings,
    typeof formatVersion === 'number' ? formatVersion : Number.NaN,
    currentSettingsFileFormat,
    settingsFileUpgrades,
    'The settings file',
  );
};
