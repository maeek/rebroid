import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
  type AutomationDefinition,
} from '@rebroid/core/automation/definition';
import { isRecord } from '../../common/object-record';
import {
  StoredFormatError,
  upgradeStoredFormat,
  type StoredFormatUpgrades,
} from '../../common/stored-format';

const apiVersionPattern = /^rebroid\.io\/automation\/v(\d+)$/;

/** The number in a definition's apiVersion, such as 2 for rebroid.io/automation/v2. */
export const automationDefinitionFormat = (apiVersion: unknown) => {
  const match =
    typeof apiVersion === 'string' ? apiVersionPattern.exec(apiVersion) : null;
  return match ? Number(match[1]) : null;
};

export const currentAutomationDefinitionFormat = automationDefinitionFormat(
  AUTOMATION_API_VERSION,
)!;

/**
 * Upgrades a saved definition from format N to N + 1. A release that changes
 * AUTOMATION_API_VERSION adds the upgrade from the previous format here, so
 * workflows saved by earlier releases keep loading. Format 1 predates stored
 * versioning and was never saved by a release that upgrades to this one.
 */
const definitionUpgrades: StoredFormatUpgrades = {};

/**
 * Reads a definition saved by the automations repository. Definitions are
 * validated when saved; this checks the envelope and upgrades older formats
 * rather than validating every step again, so a stricter rule in a later
 * release cannot make a saved workflow unreadable.
 */
export const readStoredAutomationDefinition = (
  definitionJson: string,
): AutomationDefinition => {
  const stored: unknown = JSON.parse(definitionJson);
  if (!isRecord(stored) || stored.kind !== AUTOMATION_KIND) {
    throw new StoredFormatError(
      'A saved workflow definition is not a Rebroid workflow.',
    );
  }
  const format = automationDefinitionFormat(stored.apiVersion);
  if (format === null) {
    throw new StoredFormatError(
      'A saved workflow definition has no known apiVersion.',
    );
  }
  const definition = upgradeStoredFormat(
    stored,
    format,
    currentAutomationDefinitionFormat,
    definitionUpgrades,
    'A saved workflow definition',
  );
  if (
    !isRecord(definition.metadata) ||
    !isRecord(definition.spec) ||
    !Array.isArray(definition.spec.steps)
  ) {
    throw new StoredFormatError(
      'A saved workflow definition is missing its metadata or steps.',
    );
  }
  return {
    ...definition,
    apiVersion: AUTOMATION_API_VERSION,
  } as unknown as AutomationDefinition;
};
