import type { ConfigService } from '@nestjs/config';
import type { FileOwner } from './restore-state-files';

/** Where this host keeps the state a restore replaces. */
export interface RestoreLayout {
  backupsDir: string;
  resourcePrefix: string;
  uploadsDir: string;
  web: {
    databasePath: string;
    deviceIconsDir: string;
    mfaKeyPath: string;
    /** Web runs as its own user; restored web files get it when the restore runs as root. */
    owner: FileOwner | null;
  };
  orchestrator: {
    databasePath: string;
    settingsPath: string;
    runtimeSnapshotsDir: string;
  };
  /** The keyring file Rebroid keeps itself. Null when the operator keeps the keyring elsewhere. */
  workflowKeyringPath: string | null;
  /** The operator's own keyring file, which a restore checks and never replaces. */
  operatorKeyringPath: string | null;
  /** Null when the external ADB key is not available on this host. */
  externalAdbKeysDir: string | null;
}

/** The app image's `rebroid` user, which web runs as. */
const WEB_USER = { uid: 10001, gid: 10001 };

export const operatorKeyringPath = (config: ConfigService) =>
  config.get<boolean>('app.backups.operatorKeyring')
    ? config.getOrThrow<string>('app.backups.workflowKeyringPath')
    : null;

/** Where this host keeps the state a restore replaces, from the orchestrator's configuration. */
export function restoreLayoutFromConfig(
  config: ConfigService,
  runningAsRoot = process.getuid?.() === 0,
): RestoreLayout {
  const get = (key: string) => config.getOrThrow<string>(`app.${key}`);
  const operatorKeyring = operatorKeyringPath(config);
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
    workflowKeyringPath: operatorKeyring
      ? null
      : get('backups.workflowKeyringPath') || null,
    operatorKeyringPath: operatorKeyring,
    externalAdbKeysDir:
      config.get<string>('app.backups.externalAdbKeysDir') || null,
  };
}
