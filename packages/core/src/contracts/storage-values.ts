/**
 * The places where Rebroid keeps its own files:
 * - `data`: its database, the logs of devices and what it remembers of them;
 * - `web`: accounts, sessions and pictures;
 * - `uploads`: the APK library and the files of image builds;
 * - `backups`: finished backups;
 * - `keys`: the keys that open stored passwords.
 */
export const storagePlaceIds = [
  "data",
  "web",
  "uploads",
  "backups",
  "keys",
] as const;
export type StoragePlaceId = (typeof storagePlaceIds)[number];

/** Free space in GB that new work can be told to leave. */
export const minimumFreeGbLimit = 10_000;
