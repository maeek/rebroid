/** Finished backups in the backups directory. Every name from outside is checked against it. */
const BACKUP_FILE_NAME_PATTERN = /^rebroid-backup-\d{8}T\d{6}Z(-\d+)?\.zip$/;

export const isBackupFileName = (name: string) =>
  BACKUP_FILE_NAME_PATTERN.test(name);

/** `YYYYMMDDTHHMMSSZ` for the UTC time. */
export const compactTimestamp = (at: Date) =>
  at
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');

/** `rebroid-backup-<YYYYMMDDTHHMMSSZ>[-N].zip` for the UTC time. */
export const backupFileName = (at: Date, suffix?: number) =>
  `rebroid-backup-${compactTimestamp(at)}${suffix ? `-${suffix}` : ''}.zip`;

/** The first free name for the time: the plain name, then `-2`, `-3`, … */
export const freeBackupFileName = (
  at: Date,
  taken: (name: string) => boolean,
) => {
  for (let suffix = 1; ; suffix += 1) {
    const name = backupFileName(at, suffix === 1 ? undefined : suffix);
    if (!taken(name)) return name;
  }
};

/**
 * The name an uploaded backup is stored under: the upload's own name when it
 * already matches the pattern and is free, otherwise the upload time.
 */
export const uploadedBackupFileName = (
  originalName: string | undefined,
  at: Date,
  taken: (name: string) => boolean,
) => {
  if (originalName && isBackupFileName(originalName) && !taken(originalName))
    return originalName;
  return freeBackupFileName(at, taken);
};
