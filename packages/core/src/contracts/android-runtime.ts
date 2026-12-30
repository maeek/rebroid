import { z } from "zod";
import { managedAndroidDeviceKind } from "../android/android-device";
import { displaySessionStatuses } from "../android/display-session-status";
import { viewerCommands } from "../android/viewer-control";
import { isoDateTimeField, queryInt } from "./fields";
import { named, openEnum, request } from "./schema";

/** The requests and answers of a running managed device: its files, logs, screenshots and viewer. */

// Files

/** A path in a device's data volume. The orchestrator resolves and scopes it. */
export const runtimeFilePathField = z
  .string()
  .max(4_096)
  .regex(/^\/data(?:\/[^\0]*)?$/, {
    error: "The path must be /data or inside it.",
  });

/** The name of one file or directory, without its path. */
export const runtimeFileNameField = z
  .string()
  .min(1)
  .max(255)
  .regex(/^(?!\.{1,2}$)[^/\0]*$/, {
    error: "The name must not be . or .., or contain a slash or NUL.",
  });

const runtimeFileTypeSchema = z.enum(["file", "directory"]);

const runtimeFileFields = {
  name: z.string().meta({ example: "report.pdf" }),
  path: z.string().meta({ example: "/data/media/0/Download/report.pdf" }),
  type: runtimeFileTypeSchema,
  sizeBytes: z.number().nullable().meta({ example: 1_572_864 }),
  itemCount: z.number().nullable().meta({ example: 12 }),
  modifiedAt: isoDateTimeField.nullable(),
};

export const runtimeFileSchema = named(
  "ApplicationRuntimeFileDto",
  runtimeFileFields,
);
export type RuntimeFile = z.output<typeof runtimeFileSchema>;

export const runtimeFileUploadSchema = named(
  "ApplicationRuntimeFileUploadDto",
  { ...runtimeFileFields, uploaded: z.boolean() },
);
export type RuntimeFileUpload = z.output<typeof runtimeFileUploadSchema>;

export const runtimeFileDownloadSchema = named(
  "ApplicationRuntimeFileDownloadDto",
  {
    name: z.string().meta({ example: "report.pdf" }),
    mimeType: z.string().meta({ example: "application/octet-stream" }),
    dataUrl: z
      .string()
      .meta({ example: "data:application/octet-stream;base64,SGVsbG8=" }),
  },
);
export type RuntimeFileDownload = z.output<typeof runtimeFileDownloadSchema>;

export const runtimeFileRemovalSchema = named(
  "DeleteApplicationRuntimeFileDto",
  {
    deleted: z.boolean(),
    path: z.string().meta({ example: "/data/media/0/Documents/report.pdf" }),
    type: runtimeFileTypeSchema,
  },
);
export type RuntimeFileRemoval = z.output<typeof runtimeFileRemovalSchema>;

export const createRuntimeDirectorySchema = request(
  "CreateApplicationRuntimeDirectoryDto",
  {
    parentPath: runtimeFilePathField.meta({
      example: "/data/media/0/Documents",
    }),
    name: runtimeFileNameField.meta({ example: "Reports" }),
  },
);
export type CreateRuntimeDirectory = z.output<
  typeof createRuntimeDirectorySchema
>;

export const renameRuntimeFileSchema = request(
  "RenameApplicationRuntimeFileDto",
  {
    path: runtimeFilePathField.meta({
      example: "/data/media/0/Documents/report-draft.pdf",
    }),
    name: runtimeFileNameField.meta({ example: "report.pdf" }),
  },
);
export type RenameRuntimeFile = z.output<typeof renameRuntimeFileSchema>;

export const runtimeFilesQuerySchema = z.strictObject({
  path: runtimeFilePathField.optional().meta({
    description: "Absolute path inside the active runtime data volume.",
    example: "/data",
  }),
});
export type RuntimeFilesQuery = z.output<typeof runtimeFilesQuerySchema>;

export const runtimeFileUploadQuerySchema = z.strictObject({
  ...runtimeFilesQuerySchema.shape,
  overwrite: z.enum(["true", "false", "1", "0"]).optional().meta({
    description:
      "Only true replaces an existing file with the same name. Otherwise the upload fails on a conflict.",
  }),
});
export type RuntimeFileUploadQuery = z.output<
  typeof runtimeFileUploadQuerySchema
>;

// Logs and pictures

export const runtimeLogSchema = named("ApplicationLogDto", {
  source: z.enum(["orchestrator", "container", "adb"]),
  collectedAt: isoDateTimeField,
  output: z.string().meta({ example: "container log output..." }),
});
export type RuntimeLog = z.output<typeof runtimeLogSchema>;

export const runtimeScreenshotSchema = named("ApplicationScreenshotDto", {
  mimeType: z.string().meta({ example: "image/png" }),
  dataUrl: z.string().meta({
    example: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
  }),
  capturedAt: isoDateTimeField,
});
export type RuntimeScreenshot = z.output<typeof runtimeScreenshotSchema>;

export const runtimeSnapshotSchema = named("ApplicationRuntimeSnapshotDto", {
  mimeType: z.literal("image/webp"),
  dataUrl: z.string().meta({ example: "data:image/webp;base64,UklGRg==" }),
  capturedAt: isoDateTimeField,
});
export type RuntimeSnapshot = z.output<typeof runtimeSnapshotSchema>;

// Viewer

export const androidDeviceViewerTargetSchema = named(
  "AndroidDeviceViewerTargetDto",
  {
    deviceId: z.string().meta({ format: "uuid" }),
    kind: z.literal(managedAndroidDeviceKind),
    ownerUserId: z.string().nullable(),
    runtimeId: z.string().nullable().meta({
      description:
        "Identity of the current runtime recorded for viewer authorization.",
    }),
  },
);
export type AndroidDeviceViewerTarget = z.output<
  typeof androidDeviceViewerTargetSchema
>;

const surfaceKindSchema = openEnum(["main", "virtual"]);

const newDisplaySchema = named("DisplayNewDisplayDto", {
  width: z.int(),
  height: z.int(),
  dpi: z.int(),
  desktopMode: z.boolean().optional().meta({
    description:
      "Let Android 17 or later run its desktop on the display, with apps in windows.",
  }),
});

const displaySurfaceSchema = named("DisplaySurfaceDto", {
  id: z.string(),
  sessionId: z.string(),
  kind: surfaceKindSchema,
  name: z.string(),
  status: openEnum(displaySessionStatuses),
  createdAt: isoDateTimeField,
  lastActivityAt: isoDateTimeField,
  streamPath: z.string(),
  viewerPath: z.string(),
  webrtcOfferPath: z.string(),
  displayId: z.int().optional(),
  newDisplay: newDisplaySchema.optional(),
});

/** A session as the display sidecar reports it. */
export const displaySessionSchema = named("DisplaySessionDto", {
  id: z.string(),
  appId: z.string().optional(),
  surfaceId: z.string(),
  surfaceKind: surfaceKindSchema,
  displayName: z.string(),
  displayId: z.int().optional(),
  newDisplay: newDisplaySchema.optional(),
  status: openEnum(displaySessionStatuses),
  createdAt: isoDateTimeField,
  lastActivityAt: isoDateTimeField,
  expiresAt: isoDateTimeField,
  maxExpiresAt: isoDateTimeField,
  capabilities: z.array(z.string()),
  surface: displaySurfaceSchema,
  surfaces: z.array(displaySurfaceSchema),
  streamPath: z.string(),
  viewerPath: z.string(),
  webrtcOfferPath: z.string(),
});
export type DisplaySession = z.output<typeof displaySessionSchema>;

export const scrcpySessionSchema = named("ScrcpySessionDto", {
  applicationId: z.string(),
  activityRuntimeKey: z.string().optional().meta({
    description: "Opaque runtime version for viewer activity updates.",
  }),
  player: z.string(),
  viewerServiceConfigured: z.boolean(),
  viewerTargetConnected: z.boolean(),
  viewerMessage: z.string().nullable(),
  viewerError: named("ScrcpyViewerErrorDto", {
    code: openEnum([
      "sidecar_unavailable",
      "adb_missing",
      "adb_unreachable",
      "unknown",
    ]),
    message: z.string(),
    retryable: z.boolean(),
    exitCode: z.number().nullable(),
    command: z.array(z.string()).nullable(),
    stdout: z.string().nullable(),
    stderr: z.string().nullable(),
  }).nullable(),
  displaySession: displaySessionSchema.nullable(),
});
export type ScrcpySession = z.output<typeof scrcpySessionSchema>;

const queryFlag = z.enum(["true", "false"]).optional();

/** What the viewer may do. A flag that is left out counts as false. */
const viewerAccessFields = {
  control: queryFlag,
  clipboard: queryFlag,
  screenshot: queryFlag,
};

export const virtualDisplayQuerySchema = z.strictObject(viewerAccessFields);
export type VirtualDisplayQuery = z.output<typeof virtualDisplayQuerySchema>;

export const scrcpySessionQuerySchema = z.strictObject({
  ...viewerAccessFields,
  bitrate: queryInt(1, Number.MAX_SAFE_INTEGER).optional().meta({
    description:
      "Encoder bitrate in bits per second that the viewer will request. With this or audio, the display sidecar starts capture before the viewer connects.",
  }),
  audio: queryFlag.meta({
    description: "Whether the viewer will request audio. Defaults to false.",
  }),
});
export type ScrcpySessionQuery = z.output<typeof scrcpySessionQuerySchema>;

export const recordViewerActivitySchema = request(
  "ApplicationViewerActivityDto",
  {
    ownerUserId: z.string().min(1).max(200),
    runtimeKey: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .meta({ description: "The activityRuntimeKey of the viewer's session." }),
  },
);
export type RecordViewerActivity = z.output<typeof recordViewerActivitySchema>;

export const viewerActivitySchema = named(
  "ApplicationViewerActivityResultDto",
  { id: z.string(), lastScrcpyActivityAt: isoDateTimeField },
);
export type ViewerActivity = z.output<typeof viewerActivitySchema>;

const viewerCommandField = z.enum(viewerCommands).meta({ example: "home" });

export const sendViewerControlSchema = request("ApplicationViewerControlDto", {
  command: viewerCommandField,
});
export type SendViewerControl = z.output<typeof sendViewerControlSchema>;

export const viewerControlResultSchema = named(
  "ApplicationViewerControlResponseDto",
  {
    command: viewerCommandField,
    executed: z.boolean(),
    message: z.string(),
  },
);
export type ViewerControlResult = z.output<typeof viewerControlResultSchema>;
