export const AUTOMATION_AI_RUN_MAX_TIMEOUT_MS = 900_000;
/** Characters in one prompt or one earlier message of an AI chat. */
export const AUTOMATION_AI_MESSAGE_MAX_LENGTH = 12_000;
/** Earlier messages that an AI run may be given. */
export const AUTOMATION_AI_CONVERSATION_MAX_MESSAGES = 40;

export const AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER =
  "x-rebroid-ai-default-capabilities";

export const aiCapabilityEffects = [
  "look",
  "control",
  "files",
  "network",
] as const;

/** `look` only reads; `files` and `network` change the files and the network rules of the device. */
export type AiCapabilityEffect = (typeof aiCapabilityEffects)[number];

type Effects = Record<string, AiCapabilityEffect>;

const fixedActions = {
  "screen.tap": "control",
  "screen.swipe": "control",
  "screen.typeText": "control",
  "android.key": "control",
  "android.launchPackage": "control",
  "android.openSystemSettings": "control",
  "android.expandQuickSettings": "control",
  "android.viewerCommand": "control",
  "flow.wait": "control",
} as const satisfies Effects;

const defaultRouted = {
  "vision.locate": "look",
  "vision.observe": "look",
  "android.listPackages": "look",
  "android.getSetting": "look",
} as const satisfies Effects;

const optionalRouted = {
  "clipboard.read": "look",
  "android.fileExists": "look",
  "android.listFiles": "look",
  "android.pullFile": "look",
  "android.collapsePanels": "control",
  "android.rotateDisplay": "control",
  "clipboard.write": "control",
  "android.pushFile": "files",
  "android.deleteFile": "files",
  "android.network.allowCidr": "network",
  "android.network.removeAllowedCidr": "network",
  "android.network.clearAllowedCidrs": "network",
  "android.network.setRestrictions": "network",
  "android.network.resetPolicy": "network",
  "android.network.setEgressGateway": "network",
} as const satisfies Effects;

export type RoutedAiCapability =
  keyof typeof defaultRouted | keyof typeof optionalRouted;

const effects = new Map<string, AiCapabilityEffect>(
  Object.entries({ ...fixedActions, ...defaultRouted, ...optionalRouted }),
);

/** Every step the device agent can use, which must all be steps the orchestrator has. */
export const aiCapabilities: readonly string[] = [...effects.keys()];

export const aiCapabilityEffect = (uses: string) => effects.get(uses);

export const isDefaultAiCapability = (uses: string) =>
  Object.hasOwn(fixedActions, uses) || Object.hasOwn(defaultRouted, uses);

export const isSelectableAiCapability = (uses: string) => effects.has(uses);

export const isRoutedAiCapability = (
  uses: string,
): uses is RoutedAiCapability =>
  Object.hasOwn(defaultRouted, uses) || Object.hasOwn(optionalRouted, uses);
