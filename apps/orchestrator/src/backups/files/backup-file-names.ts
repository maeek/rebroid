import { isBackupFileName } from '@rebroid/core/contracts/backup-files';

export { isBackupFileName };

/** `YYYYMMDDTHHMMSSZ` for the UTC time. */
export const compactTimestamp = (at: Date) =>
  at
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');

/** The first free name for the UTC time and the label: the plain name, then `-2`, `-3`, … */
export const freeBackupFileName = (
  at: Date,
  taken: (name: string) => boolean,
  label?: string,
) => {
  const stem = `rebroid-backup-${compactTimestamp(at)}${label ? `-${label}` : ''}`;
  for (let suffix = 1; ; suffix += 1) {
    const name = `${stem}${suffix === 1 ? '' : `-${suffix}`}.zip`;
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
