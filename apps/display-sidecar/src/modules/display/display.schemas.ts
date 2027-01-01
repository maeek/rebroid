import { externalDesktopModes } from "@rebroid/core/android/android-device";
import { displaySessionStatuses } from "@rebroid/core/android/display-session-status";
import { viewerCommands } from "@rebroid/core/android/viewer-control";
import { displaySessionSchema } from "@rebroid/core/contracts/android-runtime";
import { isoDateTimeField } from "@rebroid/core/contracts/fields";
import { named, request } from "@rebroid/core/contracts/schema";
import { z } from "zod";
import { keyboardControlSchema } from "../shared/display-control.types";

// Only `revokeDisplaySessionsSchema` and `clipboardRequestSchema` refuse a body.
// The others document one: the services check what they use of it.

export const externalApkInstallSchema = named("ExternalApkInstallDto", {
  installed: z.boolean(),
  reason: z.string().nullable().meta({
    description:
      "Android's word for why it refused, such as INSTALL_FAILED_NO_MATCHING_ABIS.",
  }),
});

export const createDisplaySessionSchema = named("CreateDisplaySessionDto", {
  appId: z.string().optional().meta({
    description: "Caller-owned application identifier for session reuse.",
  }),
  udid: z.string().meta({
    description: "ADB serial or host:port target reachable from the sidecar.",
  }),
  ownerUserId: z.string().optional().meta({
    description: "Caller-owned user identifier for session reuse.",
  }),
  runtimeId: z.string().optional().meta({
    description: "Docker container ID for the viewer grant.",
  }),
  ttlSeconds: z.number().optional().meta({
    description:
      "Session TTL in seconds. Defaults to DISPLAY_SESSION_TTL_SECONDS.",
  }),
  capabilities: z
    .array(z.string())
    .optional()
    .meta({
      description: "Capabilities assigned to the session.",
      example: ["video", "audio", "control", "clipboard", "screenshot"],
    }),
  surfaceId: z.string().optional().meta({
    description: "Stable caller-visible surface id.",
  }),
  surfaceKind: z.enum(["main", "virtual"]).optional(),
  displayName: z.string().optional(),
  displayId: z.number().optional(),
  newDisplay: displaySessionSchema.shape.newDisplay,
  /**
   * Starts the session's capture with the viewer's stream settings before the
   * viewer connects, so its first frame is ready sooner. Ignored for external
   * devices. `DisplayPrewarmService` checks it.
   */
  prewarm: named("DisplayPrewarmDto", {
    bitrate: z.number().optional().meta({
      description:
        "Encoder bitrate the viewer will request, in bits per second.",
    }),
    audio: z.boolean().optional().meta({
      description: "Whether the viewer will request audio.",
    }),
  }).optional(),
});
export type CreateDisplaySession = z.output<typeof createDisplaySessionSchema>;

export const createDisplaySurfaceSchema = named("CreateDisplaySurfaceDto", {
  name: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  dpi: z.number().optional(),
});
export type CreateDisplaySurface = z.output<typeof createDisplaySurfaceSchema>;

export const revokeDisplaySessionsSchema = request("RevokeDisplaySessionsDto", {
  ownerUserIds: z
    .array(
      z
        .string()
        .min(1)
        .max(200)
        .refine((id) => id.trim() === id),
    )
    .min(1)
    .max(256),
});

export const displayActionSchema = named("DisplayActionDto", {
  command: z
    .string()
    .optional()
    .meta({ enum: [...viewerCommands] }),
});
export type DisplayAction = z.output<typeof displayActionSchema>;

export const displayClipboardSchema = named("DisplayClipboardDto", {
  text: z.string().optional(),
});
export type DisplayClipboard = z.output<typeof displayClipboardSchema>;

export const clipboardRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["read", "copy"]) }),
  z.strictObject({
    action: z.enum(["write", "paste"]),
    text: z.string().max(64 * 1024),
  }),
]);

export const displayKeyboardSchema = named(
  "DisplayKeyboardDto",
  keyboardControlSchema.shape,
);

export const displayWebrtcOfferSchema = named("DisplayWebrtcOfferDto", {
  sdp: z.string(),
  bitrate: z.number().optional(),
  maxFps: z.number().optional(),
  maxSize: z.number().optional().meta({
    description: "0 keeps native resolution",
  }),
  iFrameInterval: z.number().optional(),
  audio: z.boolean().optional().meta({ default: false }),
});
export type DisplayWebrtcOffer = z.output<typeof displayWebrtcOfferSchema>;

export const displayWebrtcAnswerSchema = named("DisplayWebrtcAnswerDto", {
  transport: z.literal("webrtc"),
  codec: z.literal("h264"),
  sdp: z.string(),
  iceServers: z.array(z.string()),
  profileLevelId: z.string().meta({ example: "42e033" }),
});

export const displaySessionResponseSchema = named("DisplaySessionResponseDto", {
  session: displaySessionSchema,
});

export const displaySessionListSchema = named("DisplaySessionListResponseDto", {
  items: z.array(displaySessionSchema),
});

export const displaySessionInventorySchema = named(
  "DisplaySessionInventoryDto",
  {
    items: z.array(
      named("DisplaySessionInventoryItemDto", {
        id: z.string(),
        appId: z.string().optional(),
        ownerUserId: z.string().optional(),
        status: z.enum(displaySessionStatuses),
        createdAt: isoDateTimeField,
        lastActivityAt: isoDateTimeField,
        expiresAt: isoDateTimeField,
        capabilities: z.array(z.string()),
      }),
    ),
  },
);

export const displaySessionRevocationSchema = named(
  "DisplaySessionRevocationDto",
  { released: z.number().min(0) },
);

export const displayClipboardResultSchema = named("DisplayClipboardResultDto", {
  text: z.string(),
  supported: z.boolean(),
  session: displaySessionSchema.optional(),
  transport: z.string().optional(),
});

export const displayCommandResultSchema = named("DisplayCommandResultDto", {
  ok: z.boolean(),
  session: displaySessionSchema.optional(),
  command: displayActionSchema.shape.command,
  executed: z.boolean().optional(),
  transport: z.string().optional(),
  stdout: z.string().optional(),
  stderr: z.string().optional(),
  message: z.string().optional(),
});

export const displayActionAcknowledgmentSchema = named(
  "DisplayActionAcknowledgmentDto",
  {
    ok: z.literal(true),
    command: z.enum(viewerCommands),
    executed: z.literal(true),
    transport: z.enum(["stream-control", "adb"]),
  },
);
export type DisplayActionAcknowledgment = z.output<
  typeof displayActionAcknowledgmentSchema
>;

export const displaySizeHoldSchema = named("DisplaySizeHoldDto", {
  held: z.boolean(),
});

export const displayHealthSchema = named("DisplayHealthDto", {
  ok: z.boolean(),
  service: z.string(),
});

export const displayLogcatSchema = named("DisplayLogcatDto", {
  collectedAt: isoDateTimeField,
  output: z.string(),
});

export const externalScreenshotSchema = named("ExternalScreenshotDto", {
  pngBase64: z.string(),
});

export const externalDesktopModeSchema = named("ExternalDesktopModeDto", {
  checkedAt: isoDateTimeField,
  manufacturer: z.string(),
  model: z.string(),
  androidRelease: z.string(),
  sdk: z.string(),
  oneUi: z.string().meta({
    description: "Empty when the device does not report it.",
  }),
  dexPackages: z.array(z.string()).meta({
    description: "DeX components the device lists. Reported only.",
  }),
  virtualDisplays: z.boolean().meta({
    description: "Whether the device can show a second display.",
  }),
  desktopMode: z.enum(externalDesktopModes).nullable(),
  attachmentDesktopMode: z.enum(externalDesktopModes).nullable().meta({
    description: "The desktop mode recorded when this attachment was verified.",
  }),
  attachmentVirtualDisplays: z.boolean().meta({
    description:
      "Whether this attachment recorded second display support when it was verified.",
  }),
  reason: z.string().nullable(),
});
export type ExternalDesktopModeReport = z.output<
  typeof externalDesktopModeSchema
>;
