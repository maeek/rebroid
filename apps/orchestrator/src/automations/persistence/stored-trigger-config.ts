import { isRecord } from '../../common/object-record';
import {
  StoredFormatError,
  upgradeStoredFormat,
  type StoredFormatUpgrades,
} from '../../common/stored-format';

/** Trigger configs saved before formats were recorded have none and are format 1. */
export const currentTriggerConfigFormat = 1;

/** Upgrades a saved trigger config from format N to N + 1. */
const triggerConfigUpgrades: StoredFormatUpgrades = {};

export const writeStoredTriggerConfig = (config: object) =>
  JSON.stringify({ ...config, formatVersion: currentTriggerConfigFormat });

/** The saved config, upgraded to the current format, without its format field. */
export const readStoredTriggerConfig = (triggerConfigJson: string) => {
  const stored: unknown = JSON.parse(triggerConfigJson);
  if (!isRecord(stored)) {
    throw new StoredFormatError('A saved trigger config is not an object.');
  }
  const { formatVersion = 1, ...config } = stored;
  return upgradeStoredFormat(
    config,
    typeof formatVersion === 'number' ? formatVersion : Number.NaN,
    currentTriggerConfigFormat,
    triggerConfigUpgrades,
    'A saved trigger config',
  );
};
