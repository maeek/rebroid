import { z } from "zod";
import {
  androidCgroupnsModes,
  androidContainerProfiles,
  androidRenderingModes,
  isDrmRenderDevice,
  type AndroidContainerSecuritySettings,
  type AndroidRenderingSettings,
} from "../android/redroid-runtime";
import { named, request } from "./schema";

/**
 * The settings that the orchestrator stores and a form in the browser checks
 * before it sends them. Browser code may import this file.
 */

export const defaultImageReferenceSchema = z
  .string()
  .trim()
  .min(3)
  .max(512)
  .regex(/^[\w./:@[\]-]+$/)
  .refine((reference) => !reference.includes("//"));

export const runtimeSettingsLimits = {
  /** -1 keeps devices running until someone stops them. */
  defaultInactivityTimeoutSeconds: { min: -1, max: 86_400 },
  maxApkUploadSizeMb: { min: 1, max: 512 },
} as const;

const intInRange = ({ min, max }: { min: number; max: number }) =>
  z.int().min(min).max(max);

/** Without an id: these are only some of the fields of `OrchestratorSettingsDto`. */
export const runtimeSettingsSchema = z.object({
  defaultInactivityTimeoutSeconds: intInRange(
    runtimeSettingsLimits.defaultInactivityTimeoutSeconds,
  ),
  maxApkUploadSizeMb: intInRange(runtimeSettingsLimits.maxApkUploadSizeMb),
  removeRuntimeOnStop: z.boolean(),
});

export const androidRenderingSettingsSchema = z
  .strictObject({
    mode: z.enum(androidRenderingModes),
    renderDevice: z
      .string()
      .nullable()
      .meta({ example: "/dev/dri/renderD128" }),
  })
  .refine(
    ({ mode, renderDevice }) =>
      (mode === "software" && renderDevice === null) ||
      isDrmRenderDevice(renderDevice),
    {
      path: ["renderDevice"],
      error: "Enter a DRM render device such as /dev/dri/renderD128.",
    },
  )
  .meta({
    id: "AndroidRenderingSettingsDto",
  }) satisfies z.ZodType<AndroidRenderingSettings>;

export const androidContainerSecuritySettingsSchema = request(
  "AndroidContainerSecuritySettingsDto",
  {
    profile: z.enum(androidContainerProfiles).meta({
      description:
        "How Android containers start. A stopped device picks up a change on its next start.",
    }),
    cgroupnsMode: z.enum(androidCgroupnsModes),
  },
) satisfies z.ZodType<AndroidContainerSecuritySettings>;

const timeoutMs = z.int().min(100).max(120_000).meta({ example: 15_000 });

export const ocrServiceSettingsSchema = named("OcrServiceSettingsDto", {
  endpoint: z
    .string()
    .trim()
    .pipe(z.url({ protocol: /^https?$/, error: "Enter an HTTP or HTTPS URL." }))
    .nullable()
    .meta({ example: "http://ocr-sidecar:4300" }),
  timeoutMs,
  maxImageDimension: z.int().min(320).max(4_096).meta({ example: 1_600 }),
  minConfidence: z.number().min(0).max(1).meta({ example: 0.4 }),
  language: z.string().trim().min(1).max(16).meta({ example: "en" }),
});

export const firewallServiceSettingsSchema = named(
  "OptionalServiceSettingsDto",
  {
    endpoint: z.string().trim().min(1).nullable().meta({
      description: "The URL or the socket path of the firewall agent.",
      example: "/run/rebroid-firewall/agent.sock",
    }),
    timeoutMs,
  },
);

export const dockerOperationLimitRanges = {
  maxConcurrentReads: { min: 1, max: 64 },
  maxConcurrentLongOperations: { min: 1, max: 16 },
  slowRequestWarningMs: { min: 100, max: 300_000 },
  longOperationTimeoutMs: { min: 1_000, max: 3_600_000 },
} as const;

/** How many requests the container engine gets at once, and when one is slow or late. */
export const dockerOperationLimitsSchema = z
  .strictObject({
    maxConcurrentReads: intInRange(
      dockerOperationLimitRanges.maxConcurrentReads,
    ),
    maxConcurrentLongOperations: intInRange(
      dockerOperationLimitRanges.maxConcurrentLongOperations,
    ),
    slowRequestWarningMs: intInRange(
      dockerOperationLimitRanges.slowRequestWarningMs,
    ),
    longOperationTimeoutMs: intInRange(
      dockerOperationLimitRanges.longOperationTimeoutMs,
    ),
  })
  .meta({ id: "DockerOperationLimitsDto" });
export type DockerOperationLimits = z.output<
  typeof dockerOperationLimitsSchema
>;
