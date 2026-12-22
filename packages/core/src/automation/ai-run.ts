export const AUTOMATION_AI_RUN_MAX_TIMEOUT_MS = 900_000;

export const AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER =
  "x-rebroid-ai-default-capabilities";

const fixedActionUses = [
  "screen.tap",
  "screen.swipe",
  "screen.typeText",
  "android.key",
  "android.launchPackage",
  "android.openSystemSettings",
  "android.expandQuickSettings",
  "android.viewerCommand",
  "flow.wait",
] as const;

const defaultRoutedUses = [
  "vision.locate",
  "vision.observe",
  "android.listPackages",
  "android.getSetting",
  "clipboard.read",
] as const;

const optionalRoutedUses = [
  "android.collapsePanels",
  "android.rotateDisplay",
  "clipboard.write",
  "android.fileExists",
  "android.listFiles",
  "android.pullFile",
  "android.pushFile",
  "android.deleteFile",
  "android.network.allowCidr",
  "android.network.removeAllowedCidr",
  "android.network.clearAllowedCidrs",
  "android.network.setRestrictions",
  "android.network.resetPolicy",
  "android.network.setEgressGateway",
] as const;

export type RoutedAiCapability =
  (typeof defaultRoutedUses)[number] | (typeof optionalRoutedUses)[number];

/** Every step the device agent can use, which must all be steps the orchestrator has. */
export const aiCapabilities: readonly string[] = [
  ...fixedActionUses,
  ...defaultRoutedUses,
  ...optionalRoutedUses,
];

const defaultCapabilities = new Set<string>([
  ...fixedActionUses,
  ...defaultRoutedUses,
]);
const routedCapabilities = new Set<string>([
  ...defaultRoutedUses,
  ...optionalRoutedUses,
]);
const selectableCapabilities = new Set(aiCapabilities);

export const isDefaultAiCapability = (uses: string) =>
  defaultCapabilities.has(uses);

export const isSelectableAiCapability = (uses: string) =>
  selectableCapabilities.has(uses);

export const isRoutedAiCapability = (
  uses: string,
): uses is RoutedAiCapability => routedCapabilities.has(uses);
