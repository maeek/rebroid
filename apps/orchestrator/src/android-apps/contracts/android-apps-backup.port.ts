export const ANDROID_APPS_BACKUP = Symbol('ANDROID_APPS_BACKUP');

/**
 * What a backup needs from managed devices: to start those that a backup of an
 * older release stopped. A restore uses RESTORE_MACHINES.
 */
export interface AndroidAppsBackupPort {
  list(): Promise<Array<{ id: string; name: string }>>;
  /** Starts a device that ran before, within the open-device limit of its owner. */
  start(id: string): Promise<void>;
}
