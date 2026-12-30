export type BackupArchiveErrorCode =
  'archive_invalid' | 'unknown_format' | 'format_newer' | 'checksum_mismatch';

/** A backup file that cannot be trusted: damaged, not a backup, of another format or of a newer one. */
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
