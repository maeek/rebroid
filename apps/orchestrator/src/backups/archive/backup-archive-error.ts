export type BackupArchiveErrorCode =
  'archive_invalid' | 'unknown_format' | 'checksum_mismatch';

/** A backup file that cannot be trusted: damaged, not a backup, or from an unknown format. */
export class BackupArchiveError extends Error {
  override name = 'BackupArchiveError';
  constructor(
    readonly code: BackupArchiveErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
