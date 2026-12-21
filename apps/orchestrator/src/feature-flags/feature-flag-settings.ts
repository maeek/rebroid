import { isRecord } from '../common/object-record';
import type { SettingsSectionCodec } from '../settings/contracts/settings-ports';
import {
  defaultRuntimeFeatureFlagValues,
  featureFlagDefinitions,
  isFeatureFlagKey,
  type FeatureFlagKey,
} from './feature-flag.registry';

/**
 * The teardown of a `stop_active` feature that was turned off at `revision`. It stays until the feature is turned
 * on again, so a restart can tell whether teardown still has to run.
 */
export interface PersistedFeatureShutdown {
  revision: number;
  status: 'pending' | 'applied' | 'failed';
  /** The error code of the step that failed. */
  errorCode?: string;
}

/** The feature flag section of the persisted orchestrator settings. */
export interface PersistedFeatureFlags {
  revision: number;
  values: Partial<Record<FeatureFlagKey, boolean>>;
  shutdowns?: Partial<Record<FeatureFlagKey, PersistedFeatureShutdown>>;
}

const shutdownStatuses = new Set(['pending', 'applied', 'failed']);

const normalizeShutdowns = (
  value: unknown,
): Partial<Record<FeatureFlagKey, PersistedFeatureShutdown>> => {
  if (!isRecord(value)) return {};
  const shutdowns: Partial<Record<FeatureFlagKey, PersistedFeatureShutdown>> =
    {};
  for (const [key, shutdown] of Object.entries(value)) {
    if (
      !isFeatureFlagKey(key) ||
      !isRecord(shutdown) ||
      !Number.isSafeInteger(shutdown.revision) ||
      !shutdownStatuses.has(shutdown.status as string)
    )
      continue;
    shutdowns[key] = {
      revision: Number(shutdown.revision),
      status: shutdown.status as PersistedFeatureShutdown['status'],
      ...(typeof shutdown.errorCode === 'string' && {
        errorCode: shutdown.errorCode,
      }),
    };
  }
  return shutdowns;
};

export const featureFlagSettingsCodec =
  (): SettingsSectionCodec<PersistedFeatureFlags> => ({
    defaults: () => ({
      revision: 0,
      values: defaultRuntimeFeatureFlagValues(),
      shutdowns: {},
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
      return {
        revision,
        values,
        shutdowns: normalizeShutdowns(stored?.shutdowns),
      };
    },
  });
