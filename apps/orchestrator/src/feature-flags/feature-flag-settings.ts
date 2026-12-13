import { isRecord } from '../common/object-record';
import type { SettingsSectionCodec } from '../settings/contracts/settings-ports';
import {
  defaultRuntimeFeatureFlagValues,
  featureFlagDefinitions,
  type FeatureFlagKey,
} from './feature-flag.registry';

/** The feature flag section of the persisted orchestrator settings. */
export interface PersistedFeatureFlags {
  revision: number;
  values: Partial<Record<FeatureFlagKey, boolean>>;
}

export const featureFlagSettingsCodec = (
  getSupportConfig: (key: string) => unknown,
): SettingsSectionCodec<PersistedFeatureFlags> => ({
  defaults: () => ({
    revision: 0,
    values: defaultRuntimeFeatureFlagValues(getSupportConfig),
  }),
  normalize: (value, defaults) => {
    const stored = isRecord(value) ? value : undefined;
    const storedValues = isRecord(stored?.values) ? stored.values : undefined;
    const values = { ...defaults.values };
    const missing: typeof featureFlagDefinitions = [];
    for (const definition of featureFlagDefinitions) {
      if (definition.control !== 'runtime') continue;
      const storedValue = storedValues?.[definition.key];
      if (typeof storedValue === 'boolean')
        values[definition.key] = storedValue;
      else missing.push(definition);
    }
    // A feature added after the settings were stored must not start on without a dependency the admin turned off.
    for (const definition of missing) {
      if (definition.dependencies.some((key) => values[key] === false))
        values[definition.key] = false;
    }
    const revision = Number.isSafeInteger(stored?.revision)
      ? Math.max(0, Number(stored?.revision))
      : defaults.revision;
    return { revision, values };
  },
});
