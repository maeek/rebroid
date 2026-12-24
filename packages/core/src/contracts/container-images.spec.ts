import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import { supportedGappsAndroidVersions } from "../android/redroid-runtime";
import {
  createImageBuildRecipeSchema,
  gappsBuildPresetsSchema,
  imageBuildContextFileSchema,
  imageBuildContextUploadQuerySchema,
  imageBuildJobSchema,
  imageBuildRecipeSchema,
  imagePullSchema,
  latestImageBuildQuerySchema,
  latestImageBuildSchema,
  pullImageSchema,
  startGappsBuildSchema,
  startImageBuildSchema,
} from "./container-images";

const at = "2026-12-01T10:00:00.000Z";
const id = "6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10";

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(schema.safeParse(value).success, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

/** The value with one field at its shortest and longest length, and just past both. */
const lengths = (
  value: object,
  field: string,
  { min, max }: { min: number; max: number },
) => {
  const withLength = (length: number) => ({
    ...value,
    [field]: "a".repeat(length),
  });
  return {
    allowed: [withLength(min), withLength(max)],
    refused: [...(min > 0 ? [withLength(min - 1)] : []), withLength(max + 1)],
  };
};

const recipe = {
  name: "Redroid 14 microG overlay",
  targetImage: "local/redroid-microg:14",
  baseImage: "redroid/redroid:14.0.0-latest",
  dockerfile: "FROM redroid/redroid:14.0.0-latest",
};
const definition = {
  id,
  targetImage: recipe.targetImage,
  baseImage: recipe.baseImage,
  runtimeKind: "redroid",
  androidVersion: null,
  architecture: null,
  gmsMode: "microg",
  signatureSpoofing: "external_required",
  dockerfile: recipe.dockerfile,
  contextFileIdsJson: "[]",
  createdAt: at,
  updatedAt: at,
};
const workflow = {
  builderId: "mind-the-gapps-v1",
  sourceName: "MindTheGapps",
  sourceLink: "https://gitlab.com/MindTheGapps/vendor_gapps/-/tree/upsilon",
  steps: [
    { id: "queued", label: "Queued" },
    { id: "building_gapps", label: "Build package", cacheable: true },
  ],
};
const job = {
  ...definition,
  recipeId: null,
  status: "queued",
  buildKind: "redroid_gapps_patch",
  workflow,
  phase: "queued",
  resolvedBaseDigest: null,
  mindTheGappsRevision: null,
  packageSha256: null,
  cacheState: "not_applicable",
  validationResults: { payload: { packages: 3 } },
  logTail: "",
  imageId: null,
  error: null,
  startedAt: null,
  finishedAt: null,
};

test("a recipe keeps the length limits of its texts", () => {
  for (const [field, limits] of [
    ["name", { min: 2, max: 120 }],
    ["targetImage", { min: 3, max: 256 }],
    ["baseImage", { min: 3, max: 256 }],
    ["androidVersion", { min: 0, max: 24 }],
    ["architecture", { min: 0, max: 32 }],
    ["dockerfile", { min: 1, max: 250_000 }],
  ] as const) {
    const { allowed, refused } = lengths(recipe, field, limits);
    accepts(createImageBuildRecipeSchema, allowed);
    refuses(createImageBuildRecipeSchema, refused);
  }
});

test("a recipe takes null only for its version and architecture", () => {
  accepts(createImageBuildRecipeSchema, [
    { ...recipe, androidVersion: null, architecture: null },
  ]);
  refuses(createImageBuildRecipeSchema, [
    { ...recipe, runtimeKind: null },
    { ...recipe, gmsMode: null },
    { ...recipe, signatureSpoofing: null },
    { ...recipe, contextFileIds: null },
  ]);
});

test("a recipe leaves what its image contains to the orchestrator when it is not said", () => {
  assert.deepEqual(createImageBuildRecipeSchema.parse(recipe), recipe);
  accepts(createImageBuildRecipeSchema, [
    {
      ...recipe,
      runtimeKind: "generic",
      gmsMode: "none",
      signatureSpoofing: "not_applicable",
    },
  ]);
  refuses(createImageBuildRecipeSchema, [
    { ...recipe, runtimeKind: "emulator" },
    { ...recipe, gmsMode: "all" },
    { ...recipe, signatureSpoofing: "yes" },
    { ...recipe, push: true },
  ]);
});

test("a recipe names at most 200 context files by their ids", () => {
  accepts(createImageBuildRecipeSchema, [
    { ...recipe, contextFileIds: [] },
    { ...recipe, contextFileIds: Array(200).fill(id) },
  ]);
  refuses(createImageBuildRecipeSchema, [
    { ...recipe, contextFileIds: Array(201).fill(id) },
    { ...recipe, contextFileIds: ["apks/microg.apk"] },
    { ...recipe, contextFileIds: id },
  ]);
});

test("a build is a recipe with the id of a saved one", () => {
  accepts(startImageBuildSchema, [recipe, { ...recipe, recipeId: id }]);
  refuses(startImageBuildSchema, [
    { ...recipe, recipeId: "" },
    { recipeId: id },
    { ...recipe, name: "a" },
  ]);
  refuses(createImageBuildRecipeSchema, [{ ...recipe, recipeId: id }]);
});

test("a Google Play build names a supported version and a plain image reference", () => {
  accepts(startGappsBuildSchema, [
    ...supportedGappsAndroidVersions.map((androidVersion) => ({
      androidVersion,
    })),
    { androidVersion: "14", targetImage: "a" },
    { androidVersion: "14", targetImage: "a".repeat(255) },
    { androidVersion: "14", targetImage: "registry:5000/gapps_1.0-rc@sha256" },
  ]);
  refuses(startGappsBuildSchema, [
    {},
    { androidVersion: "12" },
    { androidVersion: 14 },
    { androidVersion: "14", targetImage: "" },
    { androidVersion: "14", targetImage: "a".repeat(256) },
    { androidVersion: "14", targetImage: "-local/gapps" },
    { androidVersion: "14", targetImage: "local/gapps 14" },
  ]);
});

test("an image to pull, a context path and a build kind keep their limits", () => {
  const image = lengths({}, "image", { min: 3, max: 512 });
  accepts(pullImageSchema, image.allowed);
  refuses(pullImageSchema, [...image.refused, {}]);

  const path = lengths({}, "contextPath", { min: 1, max: 240 });
  accepts(imageBuildContextUploadQuerySchema, path.allowed);
  refuses(imageBuildContextUploadQuerySchema, [...path.refused, {}]);

  accepts(latestImageBuildQuerySchema, [
    { buildKind: "dockerfile_overlay" },
    { buildKind: "redroid_gapps_patch" },
  ]);
  refuses(latestImageBuildQuerySchema, [{}, { buildKind: "gapps" }]);
});

test("a pull is for the host Rebroid runs on unless it names another", () => {
  const image = "alpine:3";
  assert.deepEqual(pullImageSchema.parse({ image }), {
    image,
    hostId: "local",
  });
  accepts(pullImageSchema, [
    { image, hostId: "local" },
    { image, hostId: id },
  ]);
  refuses(pullImageSchema, [
    { image, hostId: "" },
    { image, hostId: "lab" },
    { image, hostId: null },
  ]);
});

test("answers are read as they are sent, without fields that are not known", () => {
  const file = {
    id,
    originalName: "microg.apk",
    contextPath: "apks/microg.apk",
    storedPath: "/data/uploads/image-build-context/a.context",
    sizeBytes: 1_024,
    sha256: "ab12",
    createdAt: at,
  };
  for (const [schema, value] of [
    [
      imagePullSchema,
      { id, image: "alpine:3", hostId: "local", phase: "registering" },
    ],
    [imageBuildContextFileSchema, file],
    [imageBuildRecipeSchema, { ...definition, name: recipe.name }],
    [imageBuildJobSchema, job],
    [imageBuildJobSchema, { ...job, workflow: null, startedAt: at }],
    [latestImageBuildSchema, { job }],
    [latestImageBuildSchema, { job: null }],
  ] as const)
    assert.deepEqual(schema.parse({ ...value, later: true }), value);
});

test("a build answers null for what it does not have yet and never leaves it out", () => {
  const { finishedAt: _, ...withoutEnd } = job;
  refuses(imageBuildJobSchema, [
    withoutEnd,
    { ...job, contextFileIdsJson: null },
    { ...job, status: "paused" },
  ]);
});

test("the source of a workflow is an https link and its steps have plain ids", () => {
  const withWorkflow = (change: object) => ({
    ...job,
    workflow: { ...workflow, ...change },
  });
  refuses(imageBuildJobSchema, [
    withWorkflow({ sourceLink: "javascript:alert(1)" }),
    withWorkflow({ sourceLink: "http://example.test/vendor_gapps" }),
    withWorkflow({ steps: [{ id: "Build GApps", label: "Build" }] }),
    { ...job, phase: "Step 1/4" },
  ]);
});

test("the presets answer what the host has left for a build", () => {
  const presets = {
    presets: [
      {
        workflow,
        androidVersion: "14",
        baseImage: recipe.baseImage,
        sourceBranch: "upsilon",
        sourceRepository: "https://gitlab.com/MindTheGapps/vendor_gapps.git",
        sourceLink: workflow.sourceLink,
        defaultTargetImage: "local/redroid-gapps:14",
      },
    ],
    resources: {
      canBuild: true,
      diskAvailableBytes: 40 * 1024 ** 3,
      memoryAvailableBytes: 8 * 1024 ** 3,
      cpuCount: 8,
      diskRequirementMet: true,
      memoryRequirementMet: true,
      cpuRecommendationMet: true,
      messages: ["Ready to build."],
    },
  };
  assert.deepEqual(gappsBuildPresetsSchema.parse(presets), presets);
  const { canBuild: _, ...withoutVerdict } = presets.resources;
  refuses(gappsBuildPresetsSchema, [
    { ...presets, resources: withoutVerdict },
    { ...presets, resources: { ...presets.resources, cpuCount: "8" } },
  ]);
});
