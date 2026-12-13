import type {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from './android-application-status';

export const ANDROID_APPS_BACKUP = Symbol('ANDROID_APPS_BACKUP');

/** One Docker volume of a device and the persistent profiles it serves. */
export interface BackupDeviceVolume {
  volumeName: string;
  /** Persistent profile names ('default' for the default profile). */
  profiles: string[];
  /** Whether the device's active profile uses this volume. */
  active: boolean;
}

export interface BackupDevice {
  id: string;
  name: string;
  ownerUserId: string | null;
  status: AndroidApplicationStatus;
  lifecycleStage: AndroidApplicationLifecycleStage;
  containerImage: string;
  /** Persistent profiles only, one entry per volume. */
  persistentVolumes: BackupDeviceVolume[];
}

/** What a backup needs from managed devices: inventory, Stop, a copy reservation and Start. */
export interface AndroidAppsBackupPort {
  listDevices(): Promise<BackupDevice[]>;
  /** Normal Stop path (drains admitted work), then waits until the device is stopped or the signal aborts. */
  stopAndWait(id: string, signal: AbortSignal): Promise<void>;
  /** Holds a 'backup' lifecycle reservation while operation runs; starts are refused meanwhile. Refuses a device that is not stopped. */
  withBackupReservation<T>(id: string, operation: () => Promise<T>): Promise<T>;
  start(id: string): Promise<void>;
}
