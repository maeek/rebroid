import { z } from 'zod';

/**
 * What a backup contains, as its manifest and its job record it; never holds
 * the passphrase. Older releases could also copy device data, so their
 * manifests and jobs set the fields about it. New ones keep the defaults.
 */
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

/** What a new backup records about itself. */
export const newBackupOptions = (contents: {
  includeUploads: boolean;
  includeExternalAdbKey: boolean;
}): BackupOptions => ({
  ...DEFAULT_BACKUP_OPTIONS,
  includeApks: contents.includeUploads,
  includeExternalAdbKey: contents.includeExternalAdbKey,
});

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
