import { parseSavedProfiles } from '../../common/utils/android-apps-profile-history.utils';
import { selectApplicationProfile } from '../../common/utils/application-profile-selection';
import { runtimeResourceNames } from '../../common/utils/runtime-resource-names';
import { ApplicationProfileMode } from '../../contracts/application-profile-mode';
import type { BackupDeviceVolume } from '../../contracts/android-apps-backup.port';

interface BackupProfileState {
  id: string;
  networkName: string;
  volumeName: string;
  profileMode: ApplicationProfileMode;
  profileName: string | null;
  savedProfilesJson: string | null;
}

/**
 * The device's persistent profile volumes, one entry per volume: profiles
 * whose names map to the same volume share it. Temporary profiles are left out.
 */
export const backupDeviceVolumes = (
  app: BackupProfileState,
  resourcePrefix: string,
): BackupDeviceVolume[] => {
  const { volumeFor } = runtimeResourceNames(app, resourcePrefix);
  const volumes = new Map<string, BackupDeviceVolume>();
  const add = (profile: string, volumeName: string, active: boolean) => {
    const volume = volumes.get(volumeName);
    if (!volume) {
      volumes.set(volumeName, { volumeName, profiles: [profile], active });
      return;
    }
    if (!volume.profiles.includes(profile)) volume.profiles.push(profile);
    volume.active ||= active;
  };
  if (app.profileMode === ApplicationProfileMode.Persistent) {
    const { name } = selectApplicationProfile(app);
    add(name, app.volumeName || volumeFor(name), true);
  }
  for (const profile of parseSavedProfiles(app.savedProfilesJson))
    if (profile.mode === ApplicationProfileMode.Persistent)
      add(profile.name, volumeFor(profile.name), false);
  return [...volumes.values()];
};
