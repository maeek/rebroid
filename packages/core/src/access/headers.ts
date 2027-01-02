import {
  assistantMarkSchema,
  unknownAssistant,
  type AssistantMark,
} from "./assistant-mark";

/** Shared secret the web sends to the orchestrator and the orchestrator sends to the web. */
export const orchestratorSecretHeader = "x-orchestrator-secret";

/** Shared secret the orchestrator sends to the display sidecar. */
export const sidecarSecretHeader = "x-rebroid-sidecar-secret";

/** Shared secret the orchestrator sends to the host firewall agent. */
export const firewallAgentSecretHeader = "x-firewall-agent-secret";

/** Shared secret the orchestrator sends to the stream relay. */
export const streamRelaySecretHeader = "x-rebroid-stream-relay-secret";

/** Whether the requesting account may allow broad internet egress (`true` or `false`). */
export const allowBroadEgressHeader = "x-rebroid-allow-broad-egress";

/** Target the display sidecar asks the web to authorize a viewer for. */
export const viewerAuthorizationHeaders = {
  app: "x-rebroid-viewer-app",
  runtime: "x-rebroid-viewer-runtime",
  owner: "x-rebroid-viewer-owner",
  /** `external` when the request comes from the external ADB broker. */
  kind: "x-rebroid-viewer-kind",
} as const;

/** Session the orchestrator asks the web to authorize a virtual machine console for. */
export const vmConsoleAuthorizationHeaders = {
  user: "x-rebroid-vm-console-user",
  host: "x-rebroid-vm-console-host",
  machine: "x-rebroid-vm-console-machine",
} as const;

/** What the web records when it refuses a container terminal. Sent only when one opens. */
export const dockerTerminalAuthorizationHeaders = {
  container: "x-rebroid-docker-terminal-container",
} as const;

/** Session the orchestrator asks the web to authorize a container workspace for. */
export const workspaceAuthorizationHeaders = {
  user: "x-rebroid-workspace-user",
  accountSession: "x-rebroid-workspace-account-session",
  workspace: "x-rebroid-workspace-id",
} as const;

/** Session the orchestrator asks the web to authorize a remote desktop for. */
export const remoteDesktopAuthorizationHeaders = {
  user: "x-rebroid-remote-desktop-user",
  accountSession: "x-rebroid-remote-desktop-account-session",
  desktop: "x-rebroid-remote-desktop-id",
} as const;

/** The ids of the groups of the account that a request is for, separated by commas. */
export const accountGroupsHeader = "x-rebroid-account-groups";

/**
 * The account the web sends a request to the orchestrator for, after it
 * authorized it, and whether that account sees `all` machines or only its own.
 */
export const vmCallerHeaders = {
  user: "x-rebroid-vm-user",
  scope: "x-rebroid-vm-scope",
  groups: accountGroupsHeader,
} as const;

export const workspaceCallerHeaders = {
  user: "x-rebroid-workspace-caller",
  scope: "x-rebroid-workspace-scope",
  groups: accountGroupsHeader,
} as const;

/** The account that creates or starts an Android device. */
export const deviceCallerHeaders = {
  user: "x-rebroid-device-caller",
  scope: "x-rebroid-device-scope",
  groups: accountGroupsHeader,
} as const;

export const remoteDesktopCallerHeaders = {
  user: "x-rebroid-remote-desktop-caller",
  scope: "x-rebroid-remote-desktop-scope",
  groups: accountGroupsHeader,
} as const;

/**
 * Whether the web sends a request to the orchestrator for the console or for an
 * API token. A request that does not say `console` counts as one of a token,
 * which may change less: nothing of what Rebroid runs itself. `assistant:` comes
 * before the ids of the AI assistants it is for: what they save or start keeps
 * to their limits.
 */
export const requestSourceHeader = "x-rebroid-request-source";
export const requestSources = {
  console: "console",
  token: "api-token",
} as const;
export type RequestSource =
  | (typeof requestSources)[keyof typeof requestSources]
  | `assistant:${AssistantMark}`;

const assistantPrefix = "assistant:";

export const assistantSource = (mark: AssistantMark): RequestSource =>
  `assistant:${mark}`;

/** The assistants that a request is for. Undefined when it is from a person or another token. */
export const assistantsOfSource = (
  source: RequestSource,
): AssistantMark | undefined =>
  source.startsWith(assistantPrefix)
    ? source.slice(assistantPrefix.length)
    : undefined;

/**
 * Reads the header. What it does not know counts as a token, and assistants that
 * it cannot read as one that is not known, so that the limits still hold.
 */
export const readRequestSource = (value: unknown): RequestSource => {
  if (value === requestSources.console) return requestSources.console;
  if (typeof value !== "string" || !value.startsWith(assistantPrefix))
    return requestSources.token;
  const mark = assistantMarkSchema.safeParse(
    value.slice(assistantPrefix.length),
  );
  return assistantSource(mark.success ? mark.data : unknownAssistant);
};

/** Headers that carry secrets and must be redacted from logs. */
export const secretHeaders = [
  orchestratorSecretHeader,
  sidecarSecretHeader,
  firewallAgentSecretHeader,
  streamRelaySecretHeader,
] as const;
