import {
  externalAdbTcpCheckStatuses,
  externalDesktopModes,
  externalDeviceFailures,
  externalDeviceStates,
  externalExtraDisplays,
  externalWirelessPairingStatuses,
} from "@rebroid/core/android/android-device";
import { isoDateTimeField } from "@rebroid/core/contracts/fields";
import { named } from "@rebroid/core/contracts/schema";
import { z } from "zod";

const digestField = z.string().regex(/^[a-f0-9]{64}$/);
const endpointField = z.string().max(21);

/** Documents the body. `isExternalWirelessPairing` checks it. */
export const wirelessPairingSchema = named("WirelessPairingDto", {
  method: z.enum(["qr", "code"]),
  password: z.string().meta({ writeOnly: true }),
  endpoint: z.string().optional().meta({
    description: "Pairing IP address and port for code pairing.",
  }),
  service: z.string().optional().meta({
    description: "Random service instance in the QR code.",
  }),
});

export const tcpCheckSchema = z.strictObject({ endpoint: endpointField });

export const connectSchema = z.discriminatedUnion("transport", [
  z.strictObject({ transport: z.literal("usb"), selector: digestField }),
  z.strictObject({ transport: z.literal("tcp"), selector: endpointField }),
]);

export const verifySchema = z
  .strictObject({
    proof: z.enum([
      "physical",
      "challenge",
      "android_prompt",
      "phone_code",
      "trusted",
    ]),
    code: z
      .string()
      .regex(/^[0-9]{6}$/)
      .optional()
      .meta({ writeOnly: true }),
    trustDigest: digestField.optional().meta({
      writeOnly: true,
      description: "Stored digest of the device-held secret for trusted proof.",
    }),
  })
  .refine((value) => (value.proof === "trusted") === !!value.trustDigest);

export const externalAdbCandidatesSchema = z.array(
  named("ExternalAdbCandidateDto", {
    candidateId: z.uuid(),
    label: z.string(),
    state: z.string(),
  }),
);

export const externalAdbSelectorSchema = named("ExternalAdbSelectorDto", {
  selector: z.string(),
});

export const wirelessPairingResultSchema = named("WirelessPairingResultDto", {
  status: z.enum(externalWirelessPairingStatuses),
  pairingEndpoint: z.string().optional(),
  connectionEndpoint: z.string().optional(),
});

export const externalAdbTcpCheckSchema = named("ExternalAdbTcpCheckDto", {
  status: z.enum(externalAdbTcpCheckStatuses),
});

const displaySide = z.int().min(1).max(65_535);

export const externalAdbConnectionSchema = named("ExternalAdbConnectionDto", {
  displaySize: named("ExternalDisplaySizeDto", {
    width: displaySide,
    height: displaySide,
  }).optional(),
  /** What the device reported when it was last verified. */
  profile: named("ExternalDeviceProfileDto", {
    manufacturer: z.string(),
    model: z.string(),
    androidRelease: z.string(),
    sdk: z.string().meta({ description: "Android API level." }),
    oneUi: z.string().optional().meta({
      description: "Samsung's One UI version code.",
    }),
    extraDisplay: z.enum(externalExtraDisplays).optional(),
  }).optional(),
  desktopMode: z.enum(externalDesktopModes).optional(),
  virtualDisplays: z.boolean().optional().meta({
    description: "The device can show a second display (Android 10 or later).",
  }),
  state: z.enum(externalDeviceStates),
  failure: z.enum(externalDeviceFailures).nullable(),
  attemptId: z.string().nullable(),
  attachmentId: z.string().nullable(),
  observedAt: isoDateTimeField.nullable(),
});

export const externalAdbInstructionsSchema = named(
  "ExternalAdbInstructionsDto",
  {
    androidPromptObserved: z.boolean(),
    challenge: z.string().nullable(),
    fingerprint: z.string().nullable(),
  },
);

export const externalAdbTrustSchema = named("ExternalAdbTrustDto", {
  digest: digestField,
});

export const externalAdbUntrustSchema = named("ExternalAdbUntrustDto", {
  removed: z.boolean(),
});

export const externalAdbDetachedSchema = named("ExternalAdbDetachedDto", {
  detached: z.boolean(),
});
