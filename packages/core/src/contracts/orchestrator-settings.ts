import { z } from "zod";
import { named, request } from "./schema";
import {
  androidContainerSecuritySettingsSchema,
  androidRenderingSettingsSchema,
  defaultImageReferenceSchema,
  firewallServiceSettingsSchema,
  ocrServiceSettingsSchema,
  runtimeSettingsSchema,
} from "./settings-forms";

/** What an answer and an update check alike. */
const sharedFields = {
  androidRendering: androidRenderingSettingsSchema,
  androidContainerSecurity: androidContainerSecuritySettingsSchema,
  defaultInactivityTimeoutSeconds:
    runtimeSettingsSchema.shape.defaultInactivityTimeoutSeconds.meta({
      description: "-1 keeps sessions running until someone stops them.",
      example: 900,
    }),
  removeRuntimeOnStop: runtimeSettingsSchema.shape.removeRuntimeOnStop.meta({
    description:
      "Remove the stopped app container, its anonymous volumes, and its managed network.",
  }),
  maxApkUploadSizeMb: runtimeSettingsSchema.shape.maxApkUploadSizeMb.meta({
    example: 512,
  }),
};

const dockerImageRegistry = z.string().nullable().meta({
  description:
    "Optional registry prefix applied to image names without an explicit registry host.",
  example: "registry.internal.example:5000",
});

export const orchestratorSettingsSchema = named("OrchestratorSettingsDto", {
  ...sharedFields,
  // The deployment may set one that the form would refuse.
  defaultContainerImage: z
    .string()
    .meta({ example: "redroid/redroid:14.0.0-latest" }),
  dockerImageRegistry,
  services: named("OptionalServicesSettingsDto", {
    ocr: ocrServiceSettingsSchema,
    firewall: firewallServiceSettingsSchema,
  }),
});
export type OrchestratorSettings = z.output<typeof orchestratorSettingsSchema>;

/** An omitted setting keeps its value. A named service is replaced as a whole. */
export const updateOrchestratorSettingsSchema = request(
  "UpdateOrchestratorSettingsDto",
  z
    .object({
      ...sharedFields,
      defaultContainerImage: defaultImageReferenceSchema.meta({
        example: "redroid/redroid:14.0.0-latest",
      }),
      dockerImageRegistry,
      services: request(
        "UpdateOptionalServicesSettingsDto",
        z
          .object({
            ocr: request(
              "OcrServiceSettingsInputDto",
              ocrServiceSettingsSchema.shape,
            ),
            firewall: request(
              "OptionalServiceSettingsInputDto",
              firewallServiceSettingsSchema.shape,
            ),
          })
          .partial().shape,
      ),
    })
    .partial().shape,
);
export type UpdateOrchestratorSettings = z.output<
  typeof updateOrchestratorSettingsSchema
>;
