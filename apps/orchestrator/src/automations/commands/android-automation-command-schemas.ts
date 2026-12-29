import { deviceUserStoragePathIssue } from '@rebroid/core/android/device-storage';
import { screenOrientations } from '@rebroid/core/android/screen-orientation';
import { z } from 'zod';
import { applicationViewerControlCommands } from '../../android-apps/contracts/application-viewer-control';

const timeoutSchema = z
  .number()
  .int()
  .min(100)
  .max(120_000)
  .optional()
  .default(10_000);

export const viewerCommandSchema = z.object({
  command: z.enum(applicationViewerControlCommands),
});

export const rotateSchema = z.object({
  orientation: z.enum(screenOrientations),
});

export const tapSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
});

export const normalizedPointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

export const swipeSchema = z.object({
  x1: z.number().int().min(0),
  y1: z.number().int().min(0),
  x2: z.number().int().min(0),
  y2: z.number().int().min(0),
  durationMs: z.number().int().min(50).max(5_000).optional().default(300),
});

export const swipeNormalizedSchema = z.object({
  start: normalizedPointSchema,
  end: normalizedPointSchema,
  durationMs: z.number().int().min(50).max(5_000).optional().default(300),
});

export const textSchema = z.object({
  text: z.string().max(20_000),
});

export const keySchema = z.object({
  key: z.string().min(1).max(80),
});

export const screenshotSchema = z.object({});

export const emptyInputSchema = z.object({});

const packageNameField = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/, {
    message: 'Package name must be a valid Android package identifier.',
  });

export const packageChangeSchema = z.object({
  packageName: packageNameField,
  timeoutMs: timeoutSchema,
});

export const installApkSchema = z.object({
  apkId: z.uuid().describe('The id of an APK in the library.'),
  timeoutMs: z
    .int()
    .min(10_000)
    .max(600_000)
    .default(180_000)
    .describe('How long copying and installing may take together.'),
});

export const packageNameSchema = z.object({
  packageName: packageNameField,
  timeoutMs: timeoutSchema,
  /** Saved workflows hold it. A launch that fails always fails its step now. */
  requireSuccess: z.boolean().optional().meta({ deprecated: true }),
});

export const openSystemSettingsSchema = z.object({
  screen: z.enum(['main']).optional().default('main'),
  timeoutMs: timeoutSchema,
});

export const listPackagesSchema = z.object({
  query: z.string().trim().max(120).optional().default(''),
  includeSystem: z.boolean().optional().default(false),
  maxResults: z.number().int().min(1).max(200).optional().default(50),
  timeoutMs: timeoutSchema,
});

export const waitSchema = z.object({
  durationMs: z.number().int().min(1).max(120_000),
});

export const textWaitSchema = z.object({
  text: z
    .string()
    .min(1)
    .max(500)
    .refine((text) => text.trim().length > 0),
  match: z.enum(['exact', 'contains']).optional().default('exact'),
  timeoutMs: timeoutSchema,
  intervalMs: z.number().int().min(250).max(10_000).optional().default(1_000),
});

export const shellSchema = z.object({
  command: z.string().min(1).max(4_000),
  timeoutMs: z.number().int().min(100).max(120_000).optional().default(15_000),
});

export const androidSettingSchema = z.object({
  namespace: z.enum(['system', 'secure', 'global']),
  key: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[A-Za-z0-9_.:-]+$/, {
      message: 'Setting key contains unsupported characters.',
    }),
  timeoutMs: timeoutSchema,
});

const remotePathSchema = z
  .string()
  .min(1)
  .max(500)
  .superRefine((value, context) => {
    const issue = deviceUserStoragePathIssue(value);
    if (issue) context.addIssue({ code: 'custom', message: issue });
  });

export const fileSchema = z.object({
  path: remotePathSchema,
});

export const filePushSchema = z.object({
  path: remotePathSchema,
  contentBase64: z.string().max(8_000_000),
});
