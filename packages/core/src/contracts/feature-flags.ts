import { z } from "zod";
import {
  featureFlagKeys,
  featureOwners,
  shutdownItemKinds,
  usageSetupOptionIds,
} from "../capabilities/index";
import { isoDateTimeField } from "./fields";
import { named, request } from "./schema";

const featureKey = z.enum(featureFlagKeys);
const usageSetupOptionId = z.enum(usageSetupOptionIds);
/** The revision of the flags that a change was made from. `z.int()` allows safe integers only. */
const knownRevision = z.int().min(0).meta({ example: 3 });

// ---------- answers ----------

export const featureSupportSchema = named("FeatureSupportDto", {
  /**
   * Whether the deployment provides what a feature needs.
   *
   * - `available`: it is provided and answers.
   * - `not_configured`: a required config value is empty.
   * - `missing`: a configured socket or path does not exist.
   * - `unreachable`: it exists but did not answer within the probe deadline.
   */
  status: z.enum(["available", "not_configured", "missing", "unreachable"]),
  /** Short and for people. It carries no secrets and no raw upstream errors. */
  message: z.string().meta({ example: "Docker engine answers." }),
});
export type FeatureSupport = z.output<typeof featureSupportSchema>;

export const featureFlagStateSchema = named("FeatureFlagStateDto", {
  key: featureKey,
  owner: z.enum(featureOwners),
  revision: z.number(),
  description: z.string(),
  control: z.enum(["runtime", "deployment"]),
  mutable: z.boolean(),
  enabled: z.boolean(),
  supported: z.boolean(),
  support: featureSupportSchema,
  effective: z.boolean(),
  syncStatus: z.enum(["applied", "pending", "restart_required", "failed"]),
  syncErrorCode: z.string().nullable().meta({
    description:
      "The error code of the step that failed when syncStatus is failed.",
  }),
  disablePolicy: z.enum([
    "block_new",
    "drain_active",
    "stop_active",
    "restart_required",
  ]),
  lifecycle: z.enum(["permanent", "rollout"]),
  removalCondition: z.string().nullable(),
  dependencies: z.array(featureKey),
  conflicts: z.array(featureKey),
});
export type FeatureFlagState = z.output<typeof featureFlagStateSchema>;

export const featureFlagManifestSchema = named("FeatureFlagManifestDto", {
  revision: z.number(),
  features: z.array(featureFlagStateSchema),
});
export type FeatureFlagManifest = z.output<typeof featureFlagManifestSchema>;

export const featureShutdownImpactSchema = named("FeatureShutdownImpactDto", {
  feature: featureKey,
  items: z.array(
    named("FeatureShutdownImpactItemDto", {
      kind: z.enum(shutdownItemKinds),
      count: z.number(),
    }),
  ),
});
export type FeatureShutdownImpact = z.output<
  typeof featureShutdownImpactSchema
>;

export const featureDisableImpactSchema = named("FeatureDisableImpactDto", {
  revision: z.number(),
  features: z.array(featureKey).meta({
    description:
      "Every feature the changes turn off, including the features that need them.",
  }),
  impacts: z.array(featureShutdownImpactSchema),
});
export type FeatureDisableImpact = z.output<typeof featureDisableImpactSchema>;

export const usageSetupOptionSchema = named("UsageSetupOptionDto", {
  id: usageSetupOptionId,
  flags: z.array(featureKey),
  support: featureSupportSchema,
  selectable: z.boolean(),
  selected: z.boolean().meta({
    description: "Whether the option is on now: the pre-selection.",
  }),
  requires: z.array(usageSetupOptionId),
});
export type UsageSetupOption = z.output<typeof usageSetupOptionSchema>;

export const usageSetupSchema = named("UsageSetupDto", {
  status: z.enum(["pending", "done"]),
  revision: z.number(),
  completedAt: isoDateTimeField.nullable(),
  completedBy: z.string().nullable(),
  options: z.array(usageSetupOptionSchema),
});
export type UsageSetup = z.output<typeof usageSetupSchema>;

// ---------- requests ----------

export const featureFlagChangesSchema = z
  .array(
    request("FeatureFlagChangeDto", { key: featureKey, enabled: z.boolean() }),
  )
  .min(1)
  .max(featureFlagKeys.length);
export type FeatureFlagChange = z.output<
  typeof featureFlagChangesSchema
>[number];

export const updateFeatureFlagsSchema = request("UpdateFeatureFlagsDto", {
  revision: knownRevision,
  changes: featureFlagChangesSchema,
});
export type UpdateFeatureFlags = z.output<typeof updateFeatureFlagsSchema>;

export const resetFeatureFlagsSchema = request("ResetFeatureFlagsDto", {
  revision: knownRevision,
});
export type ResetFeatureFlags = z.output<typeof resetFeatureFlagsSchema>;

export const featureDisableImpactRequestSchema = request(
  "FeatureDisableImpactRequestDto",
  { changes: featureFlagChangesSchema },
);
export type FeatureDisableImpactRequest = z.output<
  typeof featureDisableImpactRequestSchema
>;

export const applyUsageSetupSchema = request("ApplyUsageSetupDto", {
  revision: knownRevision,
  selection: z.array(usageSetupOptionId).max(usageSetupOptionIds.length),
  completedBy: z.string().max(200).optional().meta({
    description: "The account that finished the setup, for the record.",
  }),
});
export type ApplyUsageSetup = z.output<typeof applyUsageSetupSchema>;
