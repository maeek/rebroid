import { z } from "zod";
import {
  runtimeImageGmsModes,
  runtimeImageKinds,
  runtimeImageSignatureSpoofingStates,
  supportedGappsAndroidVersions,
} from "../android/redroid-runtime";
import { displayNameField, isoDateTimeField } from "./fields";
import { named, request } from "./schema";

/** The requests and answers of image pulls, custom image builds and Google Play builds. */

const androidVersionField = z.enum(supportedGappsAndroidVersions);

// Pulls

export const pullImageSchema = request("PullContainerImageDto", {
  image: z
    .string()
    .min(3)
    .max(512)
    .meta({ example: "redroid/redroid:14.0.0-latest" }),
  hostId: z
    .union([z.literal("local"), z.uuid()])
    .default("local")
    .meta({
      description:
        "The Docker host that pulls the image. `local` is the host Rebroid runs on.",
    }),
});
export type PullImage = z.output<typeof pullImageSchema>;

export const imagePullSchema = named("ContainerImagePullJobDto", {
  id: z.uuid(),
  image: z.string(),
  hostId: z.string().meta({
    description: "`local` for the host Rebroid runs on, else a UUID.",
  }),
  phase: z.enum([
    "queued",
    "contacting-registry",
    "transferring-layers",
    "registering",
    "pulled",
    "failed",
  ]),
});
export type ImagePull = z.output<typeof imagePullSchema>;

// Build context files

export const imageBuildContextFileSchema = named(
  "ContainerImageBuildContextFile",
  {
    id: z.string(),
    originalName: z.string().meta({ example: "microg.apk" }),
    contextPath: z.string().meta({ example: "apks/microg.apk" }),
    storedPath: z.string(),
    sizeBytes: z.number(),
    sha256: z.string(),
    createdAt: isoDateTimeField,
  },
);
export type ImageBuildContextFile = z.output<
  typeof imageBuildContextFileSchema
>;

/** Where an uploaded file goes in the build context. The file itself is the multipart body. */
export const imageBuildContextUploadQuerySchema = z.strictObject({
  contextPath: z.string().min(1).max(240).meta({ example: "apks/microg.apk" }),
});
export type ImageBuildContextUploadQuery = z.output<
  typeof imageBuildContextUploadQuerySchema
>;

export const imageBuildContextFileRemovalSchema = named(
  "ContainerImageBuildContextFileRemovalDto",
  { id: z.string(), removed: z.boolean() },
);
export type ImageBuildContextFileRemoval = z.output<
  typeof imageBuildContextFileRemovalSchema
>;

// Recipes and builds

const imageBuildStatuses = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
] as const;
export type ImageBuildStatus = (typeof imageBuildStatuses)[number];

const imageBuildKinds = ["dockerfile_overlay", "redroid_gapps_patch"] as const;
export type ImageBuildKind = (typeof imageBuildKinds)[number];

const imageBuildCacheStates = [
  "not_applicable",
  "hit",
  "miss",
  "built",
] as const;
export type ImageBuildCacheState = (typeof imageBuildCacheStates)[number];

/**
 * A generic image gets other defaults for `gmsMode` and `signatureSpoofing`, so
 * they are documented here and filled in by the orchestrator.
 */
export const createImageBuildRecipeSchema = request(
  "CreateContainerImageRecipeDto",
  {
    name: displayNameField.meta({ example: "Redroid 14 microG overlay" }),
    targetImage: z
      .string()
      .min(3)
      .max(256)
      .meta({ example: "local/redroid-microg:14" }),
    baseImage: z
      .string()
      .min(3)
      .max(256)
      .meta({ example: "redroid/redroid:14.0.0-latest" }),
    runtimeKind: z
      .enum(runtimeImageKinds)
      .optional()
      .meta({ default: "redroid" }),
    androidVersion: z
      .string()
      .max(24)
      .nullable()
      .optional()
      .meta({ example: "14" }),
    architecture: z
      .string()
      .max(32)
      .nullable()
      .optional()
      .meta({ example: "amd64" }),
    gmsMode: z
      .enum(runtimeImageGmsModes)
      .optional()
      .meta({ default: "microg" }),
    signatureSpoofing: z
      .enum(runtimeImageSignatureSpoofingStates)
      .optional()
      .meta({ default: "external_required" }),
    dockerfile: z.string().min(1).max(250_000),
    contextFileIds: z.array(z.uuid()).max(200).optional(),
  },
);
export type CreateImageBuildRecipe = z.output<
  typeof createImageBuildRecipeSchema
>;

export const startImageBuildSchema = request("StartContainerImageBuildDto", {
  ...createImageBuildRecipeSchema.shape,
  recipeId: z.uuid().optional(),
});
export type StartImageBuild = z.output<typeof startImageBuildSchema>;

const buildDefinitionFields = {
  id: z.string(),
  targetImage: z.string().meta({ example: "local/redroid-microg:14" }),
  baseImage: z.string().meta({ example: "redroid/redroid:14.0.0-latest" }),
  runtimeKind: z.enum(runtimeImageKinds),
  androidVersion: z.string().nullable().meta({ example: "14" }),
  architecture: z.string().nullable().meta({ example: "amd64" }),
  gmsMode: z.enum(runtimeImageGmsModes),
  signatureSpoofing: z.enum(runtimeImageSignatureSpoofingStates),
  dockerfile: z.string(),
  contextFileIdsJson: z.string(),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
};

export const imageBuildRecipeSchema = named("ContainerImageBuildRecipe", {
  ...buildDefinitionFields,
  name: z.string().meta({ example: "Redroid 14 microG overlay" }),
});
export type ImageBuildRecipe = z.output<typeof imageBuildRecipeSchema>;

/** The id of a step, and the phase of a build that runs it. */
const stepIdField = z.string().regex(/^[a-z_]+$/);

/** Shown as a link, so it is never anything but https. */
const sourceLinkField = z.url({ protocol: /^https$/ });

const gappsStepSchema = named("GappsStepDto", {
  id: stepIdField,
  label: z.string(),
  cacheable: z.boolean().optional(),
});
export type GappsStep = z.output<typeof gappsStepSchema>;

const gappsWorkflowSchema = named("GappsWorkflowDto", {
  builderId: z.string(),
  sourceName: z.string(),
  sourceLink: sourceLinkField,
  components: z.string().optional(),
  steps: z.array(gappsStepSchema),
});
export type GappsWorkflow = z.output<typeof gappsWorkflowSchema>;

export const imageBuildJobSchema = named("ContainerImageBuildJob", {
  ...buildDefinitionFields,
  recipeId: z.string().nullable(),
  status: z.enum(imageBuildStatuses),
  buildKind: z.enum(imageBuildKinds),
  workflow: gappsWorkflowSchema.nullable(),
  phase: stepIdField,
  resolvedBaseDigest: z.string().nullable(),
  mindTheGappsRevision: z.string().nullable(),
  packageSha256: z.string().nullable(),
  cacheState: z.enum(imageBuildCacheStates),
  validationResults: z.record(z.string(), z.unknown()),
  logTail: z
    .string()
    .meta({ example: "Step 1/4 : FROM redroid/redroid:14.0.0-latest" }),
  imageId: z.string().nullable(),
  error: z.string().nullable(),
  startedAt: isoDateTimeField.nullable(),
  finishedAt: isoDateTimeField.nullable(),
});
export type ImageBuildJob = z.output<typeof imageBuildJobSchema>;

export const latestImageBuildQuerySchema = z.strictObject({
  buildKind: z.enum(imageBuildKinds),
});
export type LatestImageBuildQuery = z.output<
  typeof latestImageBuildQuerySchema
>;

export const latestImageBuildSchema = named("LatestContainerImageBuildDto", {
  job: imageBuildJobSchema.nullable(),
});
export type LatestImageBuild = z.output<typeof latestImageBuildSchema>;

// Google Play builds

export const startGappsBuildSchema = request("StartGappsBuildDto", {
  androidVersion: androidVersionField,
  targetImage: z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,254}$/)
    .optional()
    .meta({ example: "local/redroid-gapps:14" }),
});
export type StartGappsBuild = z.output<typeof startGappsBuildSchema>;

const gappsBuildPresetSchema = named("GappsBuildPresetDto", {
  workflow: gappsWorkflowSchema,
  androidVersion: androidVersionField,
  baseImage: z.string(),
  sourceBranch: z.string(),
  sourceRepository: z.string(),
  sourceLink: sourceLinkField,
  defaultTargetImage: z.string(),
});
export type GappsBuildPreset = z.output<typeof gappsBuildPresetSchema>;

export const gappsBuildPresetsSchema = named("GappsBuildPresetsResponseDto", {
  presets: z.array(gappsBuildPresetSchema),
  resources: named("GappsBuildResourceStatusDto", {
    canBuild: z.boolean(),
    diskAvailableBytes: z.number(),
    memoryAvailableBytes: z.number(),
    cpuCount: z.number(),
    diskRequirementMet: z.boolean(),
    memoryRequirementMet: z.boolean(),
    cpuRecommendationMet: z.boolean(),
    messages: z.array(z.string()),
  }),
});
export type GappsBuildPresets = z.output<typeof gappsBuildPresetsSchema>;

export const gappsCacheClearSchema = named("GappsCacheClearResponseDto", {
  androidVersion: z.string(),
  cleared: z.boolean(),
});
export type GappsCacheClear = z.output<typeof gappsCacheClearSchema>;
