import {
  featureFlagKeys,
  features,
  type FeatureFlagKey,
} from '@rebroid/core/capabilities/index';

export {
  featureFlagKeys,
  features as featureFlagRegistry,
  type FeatureFlagKey,
};

/** The feature key of virtual machines, for code that gates on it. */
export const VIRTUAL_MACHINES_FEATURE =
  'feature.virtual-machines' satisfies FeatureFlagKey;
/** The feature key of the Docker administration pages. */
export const DOCKER_FEATURE = 'feature.docker' satisfies FeatureFlagKey;
/** The feature key of the other servers that Rebroid reaches, through an agent or over SSH. */
export const AGENTS_FEATURE = 'feature.agents' satisfies FeatureFlagKey;
/** The feature key of Managed devices, External devices and Android administration. */
export const ANDROID_FEATURE = 'feature.android' satisfies FeatureFlagKey;

export const featureFlagDefinitions = featureFlagKeys.map((key) => ({
  key,
  ...features[key],
}));

export const isFeatureFlagKey = (value: string): value is FeatureFlagKey =>
  Object.hasOwn(features, value);

export const defaultRuntimeFeatureFlagValues = (): Partial<
  Record<FeatureFlagKey, boolean>
> =>
  Object.fromEntries(
    featureFlagDefinitions.map((definition) => [
      definition.key,
      definition.defaultEnabled,
    ]),
  );
