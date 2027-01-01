import {
  activityExtraMaxLength,
  activityExtraNamePattern,
  activityExtrasMax,
  activityNamePattern,
  deviceLinkIssue,
  deviceLinkMaxLength,
} from '@rebroid/core/android/device-activity';
import {
  androidPackageNamePattern,
  deviceShellCommandMaxLength,
  deviceShellCommandMaxMs,
} from '@rebroid/core/android/device-command';
import {
  deviceLogLevels,
  deviceLogMaxLines,
  deviceLogMaxMinutes,
} from '@rebroid/core/android/device-log';
import {
  deviceFilePathMaxLength,
  deviceFilePushMaxLength,
  deviceUserStoragePathIssue,
} from '@rebroid/core/android/device-storage';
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
  .regex(androidPackageNamePattern, {
    message: 'Package name must be a valid Android package identifier.',
  });

/** Empty, as the editor leaves it, means none. */
const optionalPackageNameField = z
  .string()
  .trim()
  .max(255)
  .regex(new RegExp(`^$|${androidPackageNamePattern.source}`), {
    message: 'Package name must be a valid Android package identifier.',
  })
  .default('');

export const readLogSchema = z.object({
  packageName: optionalPackageNameField.describe(
    'Only lines of this app and lines that name it, such as those about its crash. Empty reads the lines of every app and of Android.',
  ),
  level: z
    .enum(deviceLogLevels)
    .default('info')
    .describe('The lowest level to read. Crashes are errors.'),
  lines: z
    .int()
    .min(1)
    .max(deviceLogMaxLines)
    .default(200)
    .describe('How many of the newest matching lines to read.'),
  sinceMinutes: z
    .int()
    .min(0)
    .max(deviceLogMaxMinutes)
    .default(0)
    .describe(
      'Only lines of the last minutes. 0 reads as far back as Android keeps its log.',
    ),
  timeoutMs: timeoutSchema,
});

export const openLinkSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1)
    .max(deviceLinkMaxLength)
    .superRefine((url, context) => {
      const issue = deviceLinkIssue(url);
      if (issue) context.addIssue({ code: 'custom', message: issue });
    })
    .describe(
      'A web address or a deep link of an app, such as https://example.com or myapp://page.',
    ),
  packageName: optionalPackageNameField.describe(
    'The app that opens the link. Empty lets Android choose, which can ask on the screen.',
  ),
  timeoutMs: timeoutSchema,
});

export const launchActivitySchema = z.object({
  packageName: packageNameField,
  activity: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(activityNamePattern, {
      message: 'Activity must be the name of a class.',
    })
    .describe(
      'The class of the activity, such as com.example.app.SettingsActivity, or .SettingsActivity when it is in the package of the app.',
    ),
  extras: z
    .record(
      z.string().regex(activityExtraNamePattern),
      z
        .string()
        .max(activityExtraMaxLength)
        .refine((value) => !value.includes('\0'), {
          message: 'A NUL character is not allowed.',
        }),
    )
    .refine((extras) => Object.keys(extras).length <= activityExtrasMax, {
      message: `An activity takes at most ${activityExtrasMax} extras.`,
    })
    .default({})
    .describe('Text values that the activity gets, by name.'),
  timeoutMs: timeoutSchema,
});

export const packageChangeSchema = z.object({
  packageName: packageNameField,
  timeoutMs: timeoutSchema,
});

export const installApkSchema = z
  .object({
    apkId: z.uuid().optional().describe('The id of an APK in the library.'),
    newestOf: packageNameField
      .optional()
      .describe(
        'A package, to install its newest APK in the library instead of one by its id.',
      ),
    timeoutMs: z
      .int()
      .min(10_000)
      .max(600_000)
      .default(180_000)
      .describe('How long copying and installing may take together.'),
  })
  .refine(
    ({ apkId, newestOf }) => (apkId === undefined) !== (newestOf === undefined),
    'Name an APK with apkId or a package with newestOf, one of the two.',
  );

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
  command: z.string().min(1).max(deviceShellCommandMaxLength),
  timeoutMs: z
    .number()
    .int()
    .min(100)
    .max(deviceShellCommandMaxMs)
    .optional()
    .default(15_000),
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
  .max(deviceFilePathMaxLength)
  .superRefine((value, context) => {
    const issue = deviceUserStoragePathIssue(value);
    if (issue) context.addIssue({ code: 'custom', message: issue });
  });

export const fileSchema = z.object({
  path: remotePathSchema,
});

export const filePushSchema = z.object({
  path: remotePathSchema,
  contentBase64: z.string().max(deviceFilePushMaxLength),
});
