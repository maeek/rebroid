import { screenOrientations } from "@rebroid/core/android/screen-orientation";
import { isoDateTimeField } from "@rebroid/core/contracts/fields";
import { named, request } from "@rebroid/core/contracts/schema";
import { z } from "zod";

// Except for `adbUiTextSchema`, the bodies are only documented by these: the
// handlers take what an older orchestrator sends and convert it themselves.

export const adbClipboardSchema = named("AdbClipboardDto", {
  text: z.string().optional(),
});
export type AdbClipboard = z.output<typeof adbClipboardSchema>;

export const adbTapSchema = named("AdbTapDto", {
  x: z.number(),
  y: z.number(),
});
export type AdbTap = z.output<typeof adbTapSchema>;

export const adbSwipeSchema = named("AdbSwipeDto", {
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  durationMs: z.number().optional(),
});
export type AdbSwipe = z.output<typeof adbSwipeSchema>;

export const adbInputTextSchema = named("AdbInputTextDto", {
  text: z.string(),
});
export type AdbInputText = z.output<typeof adbInputTextSchema>;

export const adbKeySchema = named("AdbKeyDto", {
  key: z.string().meta({ example: "ENTER" }),
});
export type AdbKey = z.output<typeof adbKeySchema>;

export const adbRotateDisplaySchema = named("AdbRotateDisplayDto", {
  orientation: z.enum(screenOrientations),
});
export type AdbRotateDisplay = z.output<typeof adbRotateDisplaySchema>;

export const adbShellSchema = named("AdbShellDto", {
  command: z.string().meta({ example: "pm list packages" }),
  timeoutMs: z.number().optional(),
});
export type AdbShell = z.output<typeof adbShellSchema>;

export const adbFileSchema = named("AdbFileDto", {
  path: z.string().meta({ example: "/sdcard/Download/example.txt" }),
});
export type AdbFile = z.output<typeof adbFileSchema>;

export const adbPushFileSchema = named("AdbPushFileDto", {
  ...adbFileSchema.shape,
  contentBase64: z.string(),
});
export type AdbPushFile = z.output<typeof adbPushFileSchema>;

export const adbUiTextSchema = request("AdbUiTextDto", {
  text: z
    .string()
    .min(1)
    .max(500)
    .refine((text) => text.trim().length > 0),
  match: z.enum(["exact", "contains"]),
  operation: z.enum(["wait", "tap"]),
  timeoutMs: z.int().min(1).max(120_000),
  intervalMs: z.int().min(250).max(10_000),
  operationId: z.uuid().optional(),
});

export const adbClipboardResultSchema = named("AdbClipboardResultDto", {
  text: z.string(),
  supported: z.boolean(),
});

export const adbLogcatSchema = named("AdbLogcatDto", {
  source: z.literal("adb"),
  collectedAt: isoDateTimeField,
  output: z.string(),
});

export const adbScreenshotSchema = named("AdbScreenshotDto", {
  mimeType: z.literal("image/png"),
  dataUrl: z.string().meta({ example: "data:image/png;base64,iVBORw0KGgo..." }),
  capturedAt: isoDateTimeField,
});

export const adbShellResultSchema = named("AdbShellResultDto", {
  stdout: z.string(),
  stderr: z.string(),
  exitCode: z.number(),
});

const uiDumpDiagnosticsSchema = named("AdbUiDumpDiagnosticsDto", {
  command: z.string(),
  compressed: z.boolean(),
  durationMs: z.number(),
  exitCode: z.number().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  xmlBytes: z.number(),
  rawNodeCount: z.number(),
});

export const adbUiDumpSchema = named("AdbUiDumpDto", {
  status: z.enum(["available", "failed"]),
  xml: z.string().optional(),
  error: z.string().optional(),
  diagnostics: uiDumpDiagnosticsSchema.optional(),
  attempts: z.array(uiDumpDiagnosticsSchema).optional(),
  dumpedAt: isoDateTimeField,
});

export const adbUiTextResultSchema = named("AdbUiTextResultDto", {
  status: z.enum([
    "found",
    "not_found",
    "hierarchy_unavailable",
    "tap_outcome_unknown",
  ]),
  x: z.number().optional(),
  y: z.number().optional(),
});
export type AdbUiTextResult = z.output<typeof adbUiTextResultSchema>;

export const adbPullFileResultSchema = named("AdbPullFileResultDto", {
  ...adbPushFileSchema.shape,
  sizeBytes: z.number(),
});

export const adbFileExistsResultSchema = named("AdbFileExistsResultDto", {
  exists: z.boolean(),
});

export const adbListFilesResultSchema = named("AdbListFilesResultDto", {
  files: z.array(z.string()),
});
