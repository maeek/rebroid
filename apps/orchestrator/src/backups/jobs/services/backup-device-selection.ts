import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../../android-apps/contracts/android-application-status';
import type {
  BackupDevice,
  BackupDeviceVolume,
} from '../../../android-apps/contracts/android-apps-backup.port';
import type { BackupOptions } from '../../archive/backup-options';

export interface SelectedBackupDevice {
  device: BackupDevice;
  /** The volumes the profile option includes. */
  volumes: BackupDeviceVolume[];
  stopped: boolean;
}

const isStoppedBackupDevice = (device: BackupDevice) =>
  device.status === AndroidApplicationStatus.Stopped &&
  device.lifecycleStage === AndroidApplicationLifecycleStage.Stopped;

/** The devices whose data the options include, with the volumes to copy. */
export const selectBackupDevices = (
  devices: readonly BackupDevice[],
  options: Pick<BackupOptions, 'includeDeviceData' | 'deviceIds' | 'profiles'>,
): SelectedBackupDevice[] => {
  if (!options.includeDeviceData) return [];
  const chosen = options.deviceIds && new Set(options.deviceIds);
  return devices
    .filter((device) => !chosen || chosen.has(device.id))
    .map((device) => ({
      device,
      volumes:
        options.profiles === 'active'
          ? device.persistentVolumes.filter((volume) => volume.active)
          : device.persistentVolumes,
      stopped: isStoppedBackupDevice(device),
    }));
};
