import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import { featureFlagKeys, features } from "../capabilities/index";
import {
  applyUsageSetupSchema,
  featureDisableImpactRequestSchema,
  type FeatureFlagState,
  featureFlagManifestSchema,
  resetFeatureFlagsSchema,
  updateFeatureFlagsSchema,
  usageSetupSchema,
} from "./feature-flags";

/** The paths a value is refused at, or none when it is accepted. */
const refusedAt = (schema: z.ZodType, value: unknown) =>
  (schema.safeParse(value).error?.issues ?? []).map(({ path }) =>
    path.join("."),
  );

const change = { key: "feature.ocr", enabled: false };

test("an update takes a revision and one change up to one for each feature", () => {
  const update = (value: object) =>
    refusedAt(updateFeatureFlagsSchema, {
      revision: 0,
      changes: [change],
      ...value,
    });
  assert.deepEqual(update({}), []);
  assert.deepEqual(update({ revision: Number.MAX_SAFE_INTEGER }), []);
  for (const revision of [-1, 1.5, "1", null, undefined, 2 ** 53])
    assert.deepEqual(update({ revision }), ["revision"], String(revision));

  assert.deepEqual(
    update({ changes: featureFlagKeys.map((key) => ({ ...change, key })) }),
    [],
  );
  for (const changes of [
    [],
    Array.from({ length: featureFlagKeys.length + 1 }, () => change),
    undefined,
  ])
    assert.deepEqual(update({ changes }), ["changes"]);
  assert.deepEqual(
    update({ changes: [change, { ...change, key: "feature.unknown" }] }),
    ["changes.1.key"],
  );
  assert.deepEqual(update({ changes: [{ ...change, more: 1 }] }), [
    "changes.0",
  ]);
  assert.deepEqual(update({ more: 1 }), [""]);
});

test("a reset takes a revision, and an impact preview the changes alone", () => {
  assert.deepEqual(refusedAt(resetFeatureFlagsSchema, { revision: 3 }), []);
  assert.deepEqual(refusedAt(resetFeatureFlagsSchema, {}), ["revision"]);
  assert.deepEqual(
    refusedAt(featureDisableImpactRequestSchema, { changes: [change] }),
    [],
  );
  assert.deepEqual(
    refusedAt(featureDisableImpactRequestSchema, { changes: [] }),
    ["changes"],
  );
});

test("a usage setup takes known options and who finished it", () => {
  const apply = (value: object) =>
    refusedAt(applyUsageSetupSchema, { revision: 0, selection: [], ...value });
  // The orchestrator refuses an empty selection with its own code.
  assert.deepEqual(apply({}), []);
  assert.deepEqual(
    apply({
      selection: ["docker", "android", "virtual-machines"],
      completedBy: "x".repeat(200),
    }),
    [],
  );
  assert.deepEqual(apply({ selection: ["kubernetes"] }), ["selection.0"]);
  assert.deepEqual(apply({ completedBy: "x".repeat(201) }), ["completedBy"]);
});

const state = (key: (typeof featureFlagKeys)[number]): FeatureFlagState => ({
  key,
  owner: features[key].owner,
  revision: 3,
  description: features[key].description,
  control: "runtime",
  mutable: true,
  enabled: true,
  supported: true,
  support: { status: "available", message: "" },
  effective: true,
  syncStatus: "applied",
  syncErrorCode: null,
  disablePolicy: features[key].disablePolicy,
  lifecycle: "permanent",
  removalCondition: null,
  dependencies: [...features[key].dependencies],
  conflicts: [],
});

test("a manifest describes every feature", () => {
  const manifest = { revision: 3, features: featureFlagKeys.map(state) };
  assert.deepEqual(featureFlagManifestSchema.parse(manifest), manifest);
  assert.deepEqual(
    refusedAt(featureFlagManifestSchema, {
      ...manifest,
      features: [{ ...state("feature.ocr"), owner: "nobody" }],
    }),
    ["features.0.owner"],
  );
});

test("a usage setup may be unfinished", () => {
  const setup = {
    status: "pending",
    revision: 0,
    completedAt: null,
    completedBy: null,
    options: [
      {
        id: "android",
        flags: ["feature.android"],
        support: { status: "available", message: "" },
        selectable: true,
        selected: true,
        requires: ["docker"],
      },
    ],
  };
  assert.deepEqual(usageSetupSchema.parse(setup), setup);
});
