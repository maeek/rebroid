import {
  redroidImageOf,
  supportedGappsAndroidVersions,
  type SupportedGappsAndroidVersion,
} from '@rebroid/core/android/redroid-runtime';
import type { GappsBuildPreset } from '@rebroid/core/contracts/container-images';
import type { GappsBuilder, BuildStep } from './builder';
import { androidGeneric } from './android-generic';
import { mindTheGapps } from './mind-the-gapps';

type Registration = { preset: GappsBuildPreset; steps: BuildStep[] };

export function registerBuilders(builders: GappsBuilder[]) {
  const versions = new Map<SupportedGappsAndroidVersion, Registration>();
  const ids = new Set<string>();
  for (const builder of builders) {
    if (ids.has(builder.id))
      throw new Error(`Duplicate builder: ${builder.id}`);
    ids.add(builder.id);
    for (const androidVersion of builder.versions) {
      if (versions.has(androidVersion))
        throw new Error(`Duplicate builder for Android ${androidVersion}`);
      const { steps, sourceName, components, ...source } =
        builder.plan(androidVersion);
      const phases = new Set(['queued', 'complete']);
      for (const { id } of steps) {
        if (!/^[a-z_]+$/.test(id) || phases.has(id))
          throw new Error(`Invalid or duplicate build step: ${id}`);
        phases.add(id);
      }
      versions.set(androidVersion, {
        steps,
        preset: {
          androidVersion,
          ...source,
          baseImage: redroidImageOf(androidVersion),
          defaultTargetImage: `local/redroid-gapps:${androidVersion}`,
          workflow: {
            builderId: builder.id,
            sourceName,
            sourceLink: source.sourceLink,
            components,
            steps: [
              { id: 'queued', label: 'Queued' },
              ...steps.map(({ id, label, cacheable }) => ({
                id,
                label,
                cacheable,
              })),
              { id: 'complete', label: 'Complete' },
            ],
          },
        },
      });
    }
  }
  for (const version of supportedGappsAndroidVersions) {
    if (!versions.has(version))
      throw new Error(`Missing builder for Android ${version}`);
  }
  return (version: string | null) => {
    const key = supportedGappsAndroidVersions.find((v) => v === version);
    const registration = key && versions.get(key);
    if (!registration)
      throw new Error(`Unsupported Android version for GApps: ${version}.`);
    return registration;
  };
}

export const gappsBuilderFor = registerBuilders([mindTheGapps, androidGeneric]);
