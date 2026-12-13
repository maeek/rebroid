import type { ConfigService } from '@nestjs/config';
import type { RestoreLayout } from './restore-coordinator';

/** The app image's `rebroid` user, which web runs as. */
const WEB_USER = { uid: 10001, gid: 10001 };

/** Where this host keeps the state a restore replaces, from the orchestrator's configuration. */
export function restoreLayoutFromConfig(
  config: ConfigService,
  runningAsRoot = process.getuid?.() === 0,
): RestoreLayout {
  const get = (key: string) => config.getOrThrow<string>(`app.${key}`);
  return {
    backupsDir: get('backups.dir'),
    resourcePrefix: get('docker.resourcePrefix'),
    uploadsDir: get('uploadsDir'),
    web: {
      databasePath: get('backups.web.databasePath'),
      deviceIconsDir: get('backups.web.deviceIconsDir'),
      mfaKeyPath: get('backups.web.mfaKeyPath'),
      owner: runningAsRoot ? WEB_USER : null,
    },
    orchestrator: {
      databasePath: get('databasePath'),
      settingsPath: get('settingsPath'),
      runtimeSnapshotsDir: get('runtimeSnapshotsDir'),
    },
    workflowKeyringPath: get('backups.workflowKeyringPath') || null,
    externalAdbKeysDir:
      config.get<string>('app.backups.externalAdbKeysDir') || null,
  };
}
