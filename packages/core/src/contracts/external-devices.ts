import { z } from "zod";
import {
  externalAdbTcpCheckStatuses,
  externalDesktopModes,
  externalDeviceFailures,
  externalDeviceStates,
  externalDeviceTransports,
  externalDeviceTrustDurations,
  externalDeviceVerificationProofs,
  externalExtraDisplays,
  externalViewerDisplays,
  externalWirelessPairingStatuses,
  isExternalAdbTcpAllowlistEntry,
  isExternalAdbTcpEndpoint,
  maxExternalAdbTcpEndpoints,
  type ExternalAdbTcpPolicy,
  type ExternalDeviceConnection,
  type ExternalDeviceTrustPolicy,
  type ExternalWirelessPairing,
  type ExternalWirelessPairingResult,
} from "../android/android-device";
import { displaySessionStatuses } from "../android/display-session-status";
import { isoDateTimeField } from "./fields";
import { named, openEnum, request } from "./schema";

/** The requests and answers of external Android devices and their viewers. */

const uuidText = z.string().meta({ format: "uuid" });

// Answers

const externalDeviceConnectionSchema = named("ExternalDeviceConnectionDto", {
  displaySize: named("ExternalDisplaySizeDto", {
    width: z.int(),
    height: z.int(),
  }).optional(),
  profile: named("ExternalDeviceProfileDto", {
    manufacturer: z.string().meta({ example: "samsung" }),
    model: z.string().meta({ example: "SM-S931B" }),
    androidRelease: z.string().meta({ example: "16" }),
    sdk: z.string().meta({ example: "36", description: "Android API level." }),
    oneUi: z.string().optional().meta({
      example: "80500",
      description: "Samsung's One UI version code.",
    }),
    extraDisplay: openEnum(externalExtraDisplays).optional(),
  })
    .optional()
    .meta({
      description:
        "What the device reported when it was last verified. Kept while it is disconnected.",
    }),
  desktopMode: openEnum(externalDesktopModes).optional(),
  virtualDisplays: z.boolean().optional().meta({
    description: "The device can show a second display (Android 10 or later).",
  }),
  state: openEnum(externalDeviceStates),
  failure: openEnum(externalDeviceFailures).nullable(),
  attemptId: z.string().nullable(),
  attachmentId: z.string().nullable(),
  observedAt: isoDateTimeField.nullable(),
}) satisfies z.ZodType<ExternalDeviceConnection>;

export const externalDeviceSchema = named("ExternalAndroidDeviceDto", {
  kind: z.literal("external"),
  id: uuidText,
  name: z.string(),
  ownerUserId: z.string(),
  transport: z.enum(externalDeviceTransports),
  connection: externalDeviceConnectionSchema,
  createdAt: isoDateTimeField,
  remembered: z.boolean().meta({
    description: "Whether connecting skips verification for this device.",
  }),
  rememberedUntil: isoDateTimeField.nullable().meta({
    description:
      "When remembered verification ends. Null means it does not expire.",
  }),
  unattendedConnect: z.boolean().meta({
    description:
      "Whether workflows may connect this remembered device without a person present.",
  }),
});
export type ExternalDevice = z.output<typeof externalDeviceSchema>;

export const externalDeviceAvailabilitySchema = named(
  "ExternalDeviceAvailabilityDto",
  {
    enabled: z.boolean(),
    status: z.enum([
      "not_configured",
      "feature_disabled",
      "broker_unavailable",
      "available",
    ]),
    usb: openEnum(["configured", "not_configured", "unavailable"]).optional(),
    rememberDevices: z.boolean().optional().meta({
      description: "Whether people can choose to skip verification next time.",
    }),
  },
);
export type ExternalDeviceAvailability = z.output<
  typeof externalDeviceAvailabilitySchema
>;

export const externalUsbCandidateSchema = named("ExternalDeviceCandidateDto", {
  candidateId: uuidText,
  label: z.string(),
  state: z.string(),
});
export type ExternalUsbCandidate = z.output<typeof externalUsbCandidateSchema>;

export const wirelessPairingResultSchema = named("WirelessPairingResultDto", {
  status: openEnum(externalWirelessPairingStatuses),
  pairingEndpoint: z.string().optional(),
  connectionEndpoint: z.string().optional(),
}) satisfies z.ZodType<ExternalWirelessPairingResult>;

export const externalTcpCheckSchema = named("ExternalDeviceTcpCheckDto", {
  status: openEnum(externalAdbTcpCheckStatuses),
});
export type ExternalTcpCheck = z.output<typeof externalTcpCheckSchema>;

const tcpPolicyEndpoints = {
  description: "IPv4 CIDR ranges and individual IPv4 address:port entries.",
};

export const externalTcpPolicySchema = named("ExternalTcpPolicyDto", {
  revision: z.int(),
  endpoints: z.array(z.string()).meta(tcpPolicyEndpoints),
}) satisfies z.ZodType<ExternalAdbTcpPolicy>;

const trustPolicyFields = {
  enabled: z.boolean().meta({
    description: "Whether people can choose to skip verification next time.",
  }),
  days: z.literal(externalDeviceTrustDurations).nullable().meta({
    description:
      "Days a remembered device skips verification. Null never expires.",
  }),
};

export const externalDeviceTrustPolicySchema = named(
  "ExternalDeviceTrustPolicyDto",
  trustPolicyFields,
) satisfies z.ZodType<ExternalDeviceTrustPolicy>;

export const externalVerificationInstructionsSchema = named(
  "ExternalDeviceVerificationInstructionsDto",
  {
    androidPromptObserved: z.boolean(),
    challenge: z.string().nullable(),
    fingerprint: z.string().nullable(),
  },
);
export type ExternalVerificationInstructions = z.output<
  typeof externalVerificationInstructionsSchema
>;

export const forgottenExternalDeviceSchema = named(
  "ForgottenExternalDeviceDto",
  { id: uuidText },
);

export const externalViewerTargetSchema = named("ExternalViewerTargetDto", {
  deviceId: uuidText,
  ownerUserId: z.string(),
  attachmentId: uuidText,
});
export type ExternalViewerTarget = z.output<typeof externalViewerTargetSchema>;

export const externalViewerSessionSchema = named("ExternalViewerSessionDto", {
  id: uuidText,
  viewerPath: z.string(),
  audioSupported: z.boolean(),
  display: z.enum(externalViewerDisplays),
  displaySize: named("ExternalViewerDisplaySizeDto", {
    width: z.int(),
    height: z.int(),
    dpi: z.int(),
  })
    .optional()
    .meta({
      description: "The size of an extra display. Absent for the phone screen.",
    }),
});
export type ExternalViewerSession = z.output<
  typeof externalViewerSessionSchema
>;

export const externalDeviceScreenshotSchema = named(
  "ExternalViewerScreenshotDto",
  { pngBase64: z.string() },
);
export type ExternalDeviceScreenshot = z.output<
  typeof externalDeviceScreenshotSchema
>;

export const externalDeviceLogcatSchema = named("ExternalViewerLogcatDto", {
  collectedAt: isoDateTimeField,
  output: z.string(),
});
export type ExternalDeviceLogcat = z.output<typeof externalDeviceLogcatSchema>;

const reportedDesktopMode = openEnum(externalDesktopModes).nullable();

export const externalDeviceDesktopModeSchema = named("ExternalDesktopModeDto", {
  checkedAt: isoDateTimeField,
  manufacturer: z.string(),
  model: z.string(),
  androidRelease: z.string(),
  sdk: z.string(),
  oneUi: z
    .string()
    .meta({ description: "Empty when the device does not report it." }),
  dexPackages: z.array(z.string()).meta({
    description: "DeX components the device lists. Reported only.",
  }),
  virtualDisplays: z
    .boolean()
    .meta({ description: "Whether the device can show a second display." }),
  desktopMode: reportedDesktopMode,
  attachmentDesktopMode: reportedDesktopMode.meta({
    description: "Recorded by the broker when the attachment was verified.",
  }),
  recordedDesktopMode: reportedDesktopMode.meta({
    description: "Stored by the console for the current connection.",
  }),
  attachmentVirtualDisplays: z.boolean().meta({
    description: "Recorded by the broker when the attachment was verified.",
  }),
  recordedVirtualDisplays: z.boolean().meta({
    description: "Stored by the console for the current connection.",
  }),
  reason: z.string().nullable(),
});
export type ExternalDeviceDesktopMode = z.output<
  typeof externalDeviceDesktopModeSchema
>;

export const externalAdminSessionSchema = named("ExternalAdminSessionDto", {
  id: uuidText,
  provider: z.literal("external"),
  applicationId: z.string().nullable(),
  deviceName: z.string().nullable(),
  ownerUserId: z.string().nullable(),
  status: openEnum(displaySessionStatuses),
  createdAt: isoDateTimeField,
  lastActivityAt: isoDateTimeField,
  expiresAt: isoDateTimeField,
  capabilities: z.array(z.string()),
});
export type ExternalAdminSession = z.output<typeof externalAdminSessionSchema>;

export const externalViewerRevocationSchema = named(
  "ExternalViewerRevocationDto",
  { released: z.int() },
);

// Requests

const deviceName = z.string().trim().min(2).max(100);

/** Long enough for any IPv4 address with a port, or for a CIDR range. */
const maxTcpEndpointLength = 21;
const tcpEndpoint = z.string().max(maxTcpEndpointLength);

export const registerUsbExternalDeviceSchema = request(
  "RegisterUsbExternalAndroidDeviceDto",
  {
    name: deviceName,
    transport: z.literal("usb"),
    candidateId: z
      .uuid()
      .meta({ description: "Current USB discovery candidate." }),
  },
);

export const registerTcpExternalDeviceSchema = request(
  "RegisterTcpExternalAndroidDeviceDto",
  {
    name: deviceName,
    transport: z.literal("tcp"),
    endpoint: tcpEndpoint.meta({
      description: "Allowlisted IPv4 address and port for TCP.",
    }),
  },
);

export const registerExternalDeviceSchema = z
  .discriminatedUnion("transport", [
    registerUsbExternalDeviceSchema,
    registerTcpExternalDeviceSchema,
  ])
  .meta({ id: "RegisterExternalAndroidDeviceDto" });
export type RegisterExternalDevice = z.output<
  typeof registerExternalDeviceSchema
>;

export const pairWirelessExternalDeviceSchema = z
  .discriminatedUnion("method", [
    request("WirelessCodePairingDto", {
      method: z.literal("code"),
      endpoint: z.string().refine(isExternalAdbTcpEndpoint).meta({
        description: "Pairing IP address and port for code pairing.",
      }),
      password: z
        .string()
        .regex(/^[0-9]{6}$/)
        .meta({ writeOnly: true }),
    }),
    request("WirelessQrPairingDto", {
      method: z.literal("qr"),
      service: z
        .string()
        .regex(/^studio-[0-9a-f]{24}$/)
        .meta({ description: "Random service instance in the QR code." }),
      password: z
        .string()
        .regex(/^[0-9a-f]{32}$/)
        .meta({ writeOnly: true }),
    }),
  ])
  .meta({
    id: "WirelessPairingDto",
  }) satisfies z.ZodType<ExternalWirelessPairing>;

export const checkExternalTcpEndpointSchema = request(
  "ExternalTcpEndpointDto",
  { endpoint: tcpEndpoint },
);

export const updateExternalTcpPolicySchema = request(
  "ExternalTcpPolicyInputDto",
  {
    revision: z
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER - 1),
    endpoints: z
      .array(tcpEndpoint.refine(isExternalAdbTcpAllowlistEntry))
      .max(maxExternalAdbTcpEndpoints)
      .meta(tcpPolicyEndpoints),
  },
) satisfies z.ZodType<ExternalAdbTcpPolicy>;

export const updateExternalDeviceTrustPolicySchema = request(
  "ExternalDeviceTrustPolicyInputDto",
  trustPolicyFields,
) satisfies z.ZodType<ExternalDeviceTrustPolicy>;

const maxForgottenExternalDeviceTrusts = 500;

export const forgetExternalDeviceTrustsSchema = request(
  "ForgetExternalDeviceTrustsDto",
  {
    ids: z.array(z.uuid()).min(1).max(maxForgottenExternalDeviceTrusts).meta({
      description: "Devices whose remembered verification to forget.",
    }),
  },
);

export const connectExternalDeviceSchema = request(
  "ConnectExternalAndroidDeviceDto",
  {
    endpoint: z.string().refine(isExternalAdbTcpEndpoint).optional().meta({
      description: "Updated TCP connection address when reconnecting.",
    }),
  },
);

export const verifyExternalDeviceSchema = request(
  "VerifyExternalAndroidDeviceDto",
  {
    attemptId: z.uuid(),
    proof: z.enum(externalDeviceVerificationProofs),
    code: z
      .string()
      .regex(/^[0-9]{6}$/)
      .optional()
      .meta({ writeOnly: true }),
  },
);

export const rememberExternalDeviceSchema = request(
  "RememberExternalAndroidDeviceDto",
  {
    attachmentId: z.uuid().meta({
      description: "The verified attachment whose device is remembered.",
    }),
    unattendedConnect: z.boolean().optional().meta({
      description:
        "Also let workflows connect this device without a person present. Owner only.",
    }),
  },
);

export const setExternalDeviceUnattendedConnectSchema = request(
  "SetExternalDeviceUnattendedConnectDto",
  { enabled: z.boolean() },
);

export const externalViewerGrants = [
  "control",
  "clipboard",
  "screenshot",
] as const;

export const openExternalViewerSchema = request("ExternalViewerInputDto", {
  attachmentId: z.uuid(),
  grants: z
    .array(z.enum(externalViewerGrants))
    .max(externalViewerGrants.length),
  display: z.enum(externalViewerDisplays).optional().meta({ default: "phone" }),
  desktopMode: z.boolean().optional().meta({
    default: false,
    description:
      "Shows the desktop of Android on a second display. Devices with an Android version older than 17 ignore it.",
  }),
});
export type OpenExternalViewer = z.output<typeof openExternalViewerSchema>;

export const revokeExternalViewersSchema = request("ExternalViewerOwnersDto", {
  ownerUserIds: z.array(z.string().min(1).max(200)).min(1).max(256),
});
