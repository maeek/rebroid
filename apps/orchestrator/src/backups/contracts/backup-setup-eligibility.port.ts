export const BACKUP_SETUP_ELIGIBILITY = Symbol('BACKUP_SETUP_ELIGIBILITY');

/** Whether the instance is still empty enough to restore a backup from the setup screen. */
export interface BackupSetupEligibilityPort {
  check(): Promise<{ empty: boolean; reasons: string[] }>;
}
