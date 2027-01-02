import { agents } from "./agents";
import { android } from "./android";
import { automations } from "./automations";
import { containerWorkspaces } from "./container-workspaces";
import type { CapabilityDefinition, FeatureDefinition } from "./definition";
import { docker } from "./docker";
import { images } from "./images";
import { limits } from "./limits";
import { networking } from "./networking";
import { remoteDesktops } from "./remote-desktops";
import { virtualMachines } from "./virtual-machines";

/** Everything below derives from this list. A feature comes after the ones it depends on. */
export const capabilities = [
  docker,
  android,
  networking,
  automations,
  images,
  limits,
  virtualMachines,
  containerWorkspaces,
  remoteDesktops,
  agents,
] as const;

type Capability = (typeof capabilities)[number];
/** One part of the capabilities that have it. */
type PartOf<C, Name extends keyof CapabilityDefinition> = C extends {
  readonly [N in Name]: infer Part;
}
  ? Part
  : never;
type KeyOf<T> = T extends unknown ? keyof T : never;
type ValueOf<T> = T extends unknown ? T[keyof T] : never;
type NonEmpty<T> = readonly [T, ...T[]];

export type FeatureFlagKey = KeyOf<Capability["features"]>;
export type FeatureOwner = ValueOf<Capability["features"]>["owner"];
export type UsageSetupOptionId = PartOf<Capability, "setup">["id"];
export type ShutdownItemKind = PartOf<Capability, "shutdownItems">[number];
export type SecurityCheckId = PartOf<Capability, "securityChecks">[number];
export type ServiceName = PartOf<Capability, "services">[number];

export interface Feature extends FeatureDefinition {
  owner: FeatureOwner;
  dependencies: readonly FeatureFlagKey[];
  appliesWhile?: FeatureFlagKey;
}

export interface SetupOption {
  id: UsageSetupOptionId;
  features: NonEmpty<FeatureFlagKey>;
  requires: readonly UsageSetupOptionId[];
}

/** Assigning to it checks that the capabilities name only features and options that exist. */
const known: readonly {
  features: Readonly<Partial<Record<FeatureFlagKey, Feature>>>;
  setup?: SetupOption;
  shutdownItems?: readonly ShutdownItemKind[];
  securityChecks?: readonly SecurityCheckId[];
  services?: readonly ServiceName[];
}[] = capabilities;

/** The values once each. There is at least one, which `z.enum` and the types ask for. */
const listOf = <T>(values: readonly T[]): NonEmpty<T> =>
  [...new Set(values)] as [T, ...T[]];

export const features = Object.assign(
  {},
  ...known.map((capability) => capability.features),
) as Readonly<Record<FeatureFlagKey, Feature>>;

export const featureFlagKeys = listOf(
  Object.keys(features) as FeatureFlagKey[],
);
export const featureOwners = listOf(
  featureFlagKeys.map((key) => features[key].owner),
);

/** What the usage setup offers, in this order. */
export const setupOptions = known.flatMap(({ setup }) => setup ?? []);
export const usageSetupOptionIds = listOf(setupOptions.map(({ id }) => id));

export const shutdownItemKinds = listOf(
  known.flatMap(({ shutdownItems }) => shutdownItems ?? []),
);
export const securityCheckIds = listOf(
  known.flatMap(({ securityChecks }) => securityChecks ?? []),
);
export const serviceNames = listOf(
  known.flatMap(({ services }) => services ?? []),
);
