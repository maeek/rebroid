/** A tag such as `v1.2.3` or `v1.2.3-rc.1`, as the publish workflow accepts it. */
const releasePattern =
  /^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(-[0-9A-Za-z][0-9A-Za-z.-]*)?$/;

const parse = (version: string) => {
  const match = releasePattern.exec(version);
  if (!match) return null;
  const [, major, minor, patch, prerelease] = match;
  return {
    numbers: [Number(major), Number(minor), Number(patch)],
    isStable: prerelease === undefined,
  };
};

export const isRelease = (version: string) => parse(version) !== null;

export const isStableRelease = (version: string) =>
  parse(version)?.isStable === true;

/**
 * Whether a stable release is newer than the version that runs. A build from
 * source has no version to compare, so nothing is newer than it.
 */
export const isNewerRelease = (stable: string, running: string) => {
  const one = parse(stable);
  const other = parse(running);
  if (!one?.isStable || !other) return false;
  const difference = one.numbers
    .map((number, index) => number - other.numbers[index])
    .find((part) => part !== 0);
  // The release itself comes after its pre-releases.
  return difference === undefined ? !other.isStable : difference > 0;
};
