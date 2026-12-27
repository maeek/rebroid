import { androidContainerProfiles } from '@rebroid/core/android/redroid-runtime';
import { environmentBoolean } from './environment-values';

/** Profiles an operator can choose, in the console or as the default with `REDROID_CONTAINER_PROFILE`. */
export const redroidContainerProfiles = androidContainerProfiles;

/**
 * How Android containers are started:
 * - `privileged`: `--privileged`.
 * - `restricted`: the reduced capability set ReDroid needs to boot, without `--privileged`. The default.
 * - `hardened`: `restricted` with only binder's device numbers, the host's `/sys` without its
 *   submounts, and a seccomp profile that blocks `open_by_handle_at`.
 * - `unprivileged`: no added privileges. Only reachable through the legacy `REDROID_PRIVILEGED=false`.
 */
export type RedroidContainerProfile =
  (typeof redroidContainerProfiles)[number] | 'unprivileged';

export const redroidContainerProfileFromEnvironment = (
  env: NodeJS.ProcessEnv,
): RedroidContainerProfile => {
  const profile = env.REDROID_CONTAINER_PROFILE?.trim().toLowerCase();
  const legacyPrivileged = environmentBoolean(env.REDROID_PRIVILEGED, true);
  if (!profile) {
    if (!legacyPrivileged) return 'unprivileged';
    // An operator who asked for it with the legacy variable keeps `--privileged`.
    return env.REDROID_PRIVILEGED === undefined ? 'restricted' : 'privileged';
  }
  if (!legacyPrivileged) {
    throw new Error(
      'Set either REDROID_CONTAINER_PROFILE or REDROID_PRIVILEGED=false, not both.',
    );
  }
  if (!(redroidContainerProfiles as readonly string[]).includes(profile)) {
    throw new Error(
      `REDROID_CONTAINER_PROFILE must be one of ${redroidContainerProfiles.join(', ')}, received "${profile}".`,
    );
  }
  return profile as RedroidContainerProfile;
};
