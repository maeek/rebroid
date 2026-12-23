export type FeatureKey = `feature.${string}`;

export interface FeatureDefinition {
  /** The name used in support messages, such as "Needs Docker". */
  label: string;
  description: string;
  owner: string;
  control: "runtime" | "deployment";
  defaultEnabled: boolean;
  disablePolicy:
    "block_new" | "drain_active" | "stop_active" | "restart_required";
  lifecycle: "permanent" | "rollout";
  removalCondition: string | null;
  dependencies: readonly FeatureKey[];
  conflicts: readonly FeatureKey[];
  /** Another service reports whether the flag is applied, and it runs only while this feature is on. */
  appliesWhile?: FeatureKey;
  /** The console still shows the feature while the flags cannot be read. */
  shownWhileUnknown?: true;
}

/** What the apps share about one capability of Rebroid. */
export interface CapabilityDefinition {
  features: Readonly<Record<FeatureKey, FeatureDefinition>>;
  /** Its choice in the usage setup: the features the choice turns on, and the choices it needs. */
  setup?: {
    id: string;
    features: readonly [FeatureKey, ...FeatureKey[]];
    requires: readonly string[];
  };
  /** What turning its features off stops or detaches. */
  shutdownItems?: readonly string[];
  /** The checks it adds to the security audit. */
  securityChecks?: readonly string[];
  /** The Compose services whose logs belong to it. */
  services?: readonly string[];
}

/** Keeps the literal types, from which the unions of keys, owners and ids are made. */
export const defineCapability = <const C extends CapabilityDefinition>(
  capability: C,
): C => capability;

export const permanentRuntimeFeature = {
  control: "runtime",
  lifecycle: "permanent",
  removalCondition: null,
  dependencies: [],
  conflicts: [],
} as const;
