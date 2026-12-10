import { dockerSafeName } from '../../../common/docker-name';

/** Twelve hex digits of the app ID, like a short Docker or Git ID: unique in practice and never renamed. */
export const runtimeShortId = (applicationId: string) =>
  applicationId.replace(/-/g, '').slice(0, 12).toLowerCase();

/**
 * The prefix and name part the app's resources were created with. They are read back from the
 * stored network name, so changing the configured prefix later never moves existing resources.
 */
const storedNaming = (
  app: { id: string; networkName?: string },
  prefix: string,
) => {
  const stored = app.networkName ?? '';
  const shortId = runtimeShortId(app.id);
  const tail = `-net-${shortId}`;
  if (stored.endsWith(tail) && stored.length > tail.length) {
    return { prefix: stored.slice(0, -tail.length), base: shortId };
  }
  // Apps created before ID-based names kept their name at creation between the prefix and the
  // first eight ID characters. Their existing volumes keep those names.
  const legacyHead = `${prefix}-net-`;
  const legacyTail = `-${app.id.slice(0, 8)}`;
  if (
    stored.startsWith(legacyHead) &&
    stored.endsWith(legacyTail) &&
    stored.length > legacyHead.length + legacyTail.length
  ) {
    return {
      prefix,
      base: stored.slice(legacyHead.length, -legacyTail.length),
      legacySuffix: legacyTail,
    };
  }
  return { prefix, base: shortId };
};

/**
 * Names the app's runtime resources from its short ID, so renaming the app never changes them.
 * Docker labels on each resource (`com.rebroid.application-id`, and `com.rebroid.profile` on
 * volumes) tie it back to the app.
 */
export const runtimeResourceNames = (
  app: { id: string; networkName?: string },
  configuredPrefix: string,
) => {
  const {
    prefix,
    base,
    legacySuffix = '',
  } = storedNaming(app, configuredPrefix);
  return {
    containerName: `${prefix}-runtime-${base}${legacySuffix}`,
    networkName: `${prefix}-net-${base}${legacySuffix}`,
    volumeFor(profile?: string | null) {
      const segment = profile ? `-${dockerSafeName(profile, 'profile')}` : '';
      return legacySuffix
        ? `${prefix}-data-${base}${segment}${legacySuffix}`
        : `${prefix}-data-${base}${segment}`;
    },
  };
};
