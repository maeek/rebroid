/**
 * Stored documents (workflow definitions, trigger configs, the settings file)
 * carry a format version so a later release can upgrade them on read. Each
 * release keeps an upgrade from every older format it still accepts, and
 * refuses formats from a newer release instead of guessing.
 */
export class StoredFormatError extends Error {
  override readonly name = 'StoredFormatError';
}

export type StoredFormatUpgrades = Partial<
  Record<number, (document: Record<string, unknown>) => Record<string, unknown>>
>;

/**
 * Brings `document` from format `version` to `current`, applying the upgrade
 * registered for each format on the way.
 */
export const upgradeStoredFormat = (
  document: Record<string, unknown>,
  version: number,
  current: number,
  upgrades: StoredFormatUpgrades,
  what: string,
) => {
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new StoredFormatError(`${what} has an invalid format version.`);
  }
  if (version > current) {
    throw new StoredFormatError(
      `${what} uses format ${version}, written by a newer Rebroid release; this release reads up to format ${current}. Update Rebroid, or restore a backup taken with this release.`,
    );
  }
  let upgraded = document;
  for (let format = version; format < current; format += 1) {
    const upgrade = upgrades[format];
    if (!upgrade) {
      throw new StoredFormatError(
        `${what} uses format ${format}, which this release can no longer upgrade.`,
      );
    }
    upgraded = upgrade(upgraded);
  }
  return upgraded;
};
