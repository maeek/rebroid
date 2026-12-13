import { z } from 'zod';

/** What a backup contains. Stored in the manifest; never holds the passphrase. */
export interface BackupOptions {
  includeDeviceData: boolean;
  /** Leaves out shared storage apart from Android/data, obb and media. Ignored unless includeDeviceData. */
  skipUserFiles: boolean;
  profiles: 'all' | 'active';
  /** null backs up every managed device. */
  deviceIds: string[] | null;
  runningDevices: 'stop' | 'skip';
  includeApks: boolean;
  includeExternalAdbKey: boolean;
}

export const DEFAULT_BACKUP_OPTIONS: Readonly<BackupOptions> = Object.freeze({
  includeDeviceData: false,
  skipUserFiles: true,
  profiles: 'all',
  deviceIds: null,
  runningDevices: 'skip',
  includeApks: true,
  includeExternalAdbKey: false,
});

export class BackupOptionsError extends Error {
  override name = 'BackupOptionsError';
}

const backupOptionsSchema = z.strictObject({
  includeDeviceData: z.boolean(),
  skipUserFiles: z.boolean(),
  profiles: z.enum(['all', 'active']),
  deviceIds: z
    .array(z.string().trim().min(1).max(200))
    .max(10_000)
    .refine((ids) => new Set(ids).size === ids.length, 'Device IDs repeat.')
    .nullable(),
  runningDevices: z.enum(['stop', 'skip']),
  includeApks: z.boolean(),
  includeExternalAdbKey: z.boolean(),
});

const partialBackupOptionsSchema = backupOptionsSchema.partial();

/** Validates untrusted options and fills in the defaults for options left out. */
export function parseBackupOptions(input: unknown): BackupOptions {
  const parsed = partialBackupOptionsSchema.safeParse(input ?? {});
  if (!parsed.success)
    throw new BackupOptionsError(
      `Invalid backup options: ${z.prettifyError(parsed.error)}`,
    );
  const options = { ...DEFAULT_BACKUP_OPTIONS };
  for (const [key, value] of Object.entries(parsed.data))
    if (value !== undefined) Object.assign(options, { [key]: value });
  return { ...options, deviceIds: options.deviceIds && [...options.deviceIds] };
}
