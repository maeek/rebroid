import { test } from "vitest";
import assert from "node:assert/strict";
import type { z } from "zod";
import { imageBuildJobSchema } from "./container-images";

const at = "2026-12-01T10:00:00.000Z";
const id = "6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10";

const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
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
