/**
 * A backup failure whose message is safe to show to administrators. Other
 * errors are logged and reported with a generic message.
 */
export class BackupJobError extends Error {
  override name = 'BackupJobError';
  constructor(
    message: string,
    readonly code: 'backup_failed' | 'insufficient_space' = 'backup_failed',
  ) {
    super(message);
  }
}
