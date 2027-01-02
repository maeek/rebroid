import type { PermissionId } from "../access/permissions";
import { visitAutomationSteps, type AutomationDefinition } from "./definition";
import type { WorkflowMachineType } from "./machine-types";
import { isManagementStep } from "./management/action";

export type WorkflowTargetKind =
  "device" | "virtual-machine" | "container-workspace" | "container";

/** The kind of target each type runs on. */
export const machineTypeTargets: Readonly<
  Record<WorkflowMachineType, WorkflowTargetKind>
> = {
  android: "device",
  docker: "container",
  "virtual-machine": "virtual-machine",
  "container-workspace": "container-workspace",
};

/** The host stored for a container on Rebroid's own host. One of an agent follows it after a slash. Never empty, which means a device. */
export const containerEngineHostId = "container-engine";

/** The host stored for a container workspace, which only runs on Rebroid's own. Never empty, as above. */
export const containerWorkspaceHostId = "container-workspaces";

/** Connected devices are of the `device` kind and offer less than managed ones. */
export type WorkflowTargetOffer = WorkflowTargetKind | "external-device";

/**
 * `ai`: the device agent and the vision models know this kind of machine.
 * `ui-elements`: it says what is on its screen without a picture.
 * `device-log`: the log of Android, which takes no right to its shell.
 */
export const targetCapabilities = [
  "state",
  "start",
  "stop",
  "restart",
  "pause",
  "resume",
  "reset",
  "snapshots",
  "screen",
  "pointer",
  "text",
  "desktop-input",
  "clipboard",
  "ai",
  "exec",
  "logs",
  "shell",
  "files",
  "manage-files",
  "network",
  "android",
  "android-apps",
  "android-install",
  "android-ui",
  "ui-elements",
  "device-log",
  "android-system",
] as const;

export type TargetCapability = (typeof targetCapabilities)[number];

/** At least one, so that nobody can offer a capability and forget its permission. */
type NeededPermissions = readonly [PermissionId, ...PermissionId[]];

/** Input on the console of a virtual machine. Nobody controls a console they may not open. */
const consoleInput: NeededPermissions = [
  "virtual-machines:open-console",
  "virtual-machines:control-console",
];

/** Input on the screen of a container workspace, likewise. */
const workspaceInput: NeededPermissions = [
  "container-workspaces:open",
  "container-workspaces:control",
];

/**
 * What a kind of machine with an owner offers, each with the permission that
 * the same action takes outside a workflow. `ai` alone takes none: a step sees
 * the machine through `screen`, and web asks for the right to use AI only when
 * a step names a model.
 */
type OwnedOffer = Readonly<
  Partial<Record<Exclude<TargetCapability, "ai">, NeededPermissions>>
> & { readonly ai?: readonly [] };

/** `administratorOnlyTargets` guards containers: no permission stands for them. */
type AdministratorOffer = Readonly<
  Partial<Record<TargetCapability, readonly []>>
>;

/**
 * What a workflow step can use on each kind of target, and the permissions
 * that takes besides the ones the command itself requires.
 */
const offeredCapabilities: Readonly<
  Record<Exclude<WorkflowTargetOffer, "container">, OwnedOffer> & {
    container: AdministratorOffer;
  }
> = {
  device: {
    screen: ["applications:capture-screenshot"],
    pointer: ["applications:control-viewer"],
    text: ["applications:control-viewer"],
    clipboard: ["applications:sync-clipboard"],
    ai: [],
    shell: ["automations:run-adb-shell"],
    files: ["applications:transfer-files"],
    "manage-files": [
      "applications:transfer-files",
      "applications:manage-files",
    ],
    network: ["applications:configure-egress"],
    android: ["applications:control-viewer"],
    // By hand, an app is stopped, cleared or removed in Android's own settings.
    "android-apps": ["applications:control-viewer"],
    "android-install": ["applications:update-apk"],
    // It says what the screen shows.
    "android-ui": ["applications:capture-screenshot"],
    "ui-elements": ["applications:capture-screenshot"],
    "device-log": ["applications:view-logs"],
    "android-system": ["applications:control-viewer"],
  },
  "external-device": {
    screen: ["applications:capture-screenshot"],
    pointer: ["applications:control-viewer"],
    text: ["applications:control-viewer"],
    clipboard: ["applications:sync-clipboard"],
    ai: [],
    shell: ["automations:run-adb-shell"],
    files: ["applications:transfer-files"],
    "manage-files": [
      "applications:transfer-files",
      "applications:manage-files",
    ],
    android: ["applications:control-viewer"],
    "android-apps": ["applications:control-viewer"],
    "android-install": ["applications:update-apk"],
    "ui-elements": ["applications:capture-screenshot"],
    "device-log": ["applications:view-logs"],
  },
  "virtual-machine": {
    state: ["virtual-machines:view"],
    start: ["virtual-machines:start"],
    stop: ["virtual-machines:stop"],
    restart: ["virtual-machines:restart"],
    pause: ["virtual-machines:stop"],
    resume: ["virtual-machines:start"],
    reset: ["virtual-machines:restart"],
    snapshots: ["virtual-machines:manage-snapshots"],
    screen: ["virtual-machines:open-console"],
    pointer: consoleInput,
    text: consoleInput,
    "desktop-input": consoleInput,
    clipboard: [
      "virtual-machines:open-console",
      "virtual-machines:sync-console-clipboard",
    ],
  },
  "container-workspace": {
    state: ["container-workspaces:view"],
    start: ["container-workspaces:operate"],
    stop: ["container-workspaces:operate"],
    restart: ["container-workspaces:operate"],
    screen: ["container-workspaces:open"],
    pointer: workspaceInput,
    text: workspaceInput,
    "desktop-input": workspaceInput,
  },
  container: {
    state: [],
    start: [],
    stop: [],
    restart: [],
    pause: [],
    resume: [],
    exec: [],
    logs: [],
  },
};

/** Whether a command with these needs works there. */
export const offersAll = (
  on: WorkflowTargetOffer,
  needs: readonly TargetCapability[],
) => needs.every((need) => offeredCapabilities[on][need] !== undefined);

/** The permissions that these needs take there, besides the command's own. */
export const permissionsFor = (
  on: WorkflowTargetOffer,
  needs: readonly TargetCapability[],
): PermissionId[] => [
  ...new Set(
    needs.flatMap(
      (need): readonly PermissionId[] => offeredCapabilities[on][need] ?? [],
    ),
  ),
];

/**
 * The states a workflow can wait for on each kind. `guest-agent`: the agent
 * inside the guest answers. `healthy`: the health check of a container passes.
 */
export const awaitedStates = {
  device: [],
  "virtual-machine": ["running", "shut-off", "guest-agent"],
  "container-workspace": ["running", "shut-off"],
  container: ["running", "shut-off", "healthy"],
} as const satisfies Record<WorkflowTargetKind, readonly string[]>;

export type AwaitedMachineState =
  (typeof awaitedStates)[WorkflowTargetKind][number];

/** The states of all kinds together, each once. */
export const awaitedMachineStates = [
  ...new Set<AwaitedMachineState>(Object.values(awaitedStates).flat()),
];

/** Whether machines of a kind can be in this state. */
export const isAwaitedState = <Kind extends WorkflowTargetKind>(
  kind: Kind,
  state: unknown,
): state is (typeof awaitedStates)[Kind][number] =>
  awaitedStates[kind].some((awaited) => awaited === state);

/**
 * Kinds only an administrator may use. Being an administrator is not a
 * permission, so no group can grant it.
 */
export const administratorOnlyTargets: readonly WorkflowTargetKind[] = [
  "container",
];

export interface UnsupportedStep {
  id: string;
  uses: string;
  /** Set when the step works, but waits for this state, which the kind does not have. */
  state?: string;
  /** Set for a step in a block that runs on other machines: their type. */
  machineType?: WorkflowMachineType;
}

/** Whether a step waits for a state that machines of the kind never reach. */
export const waitsInVain = (
  kind: WorkflowTargetKind,
  { uses, with: input }: { uses: string; with: Record<string, unknown> },
) =>
  uses === "machine.waitForState" &&
  // A value from another step is only known when the step runs.
  typeof input.state === "string" &&
  !isAwaitedState(kind, input.state);

type NeedsOf = (uses: string) => readonly TargetCapability[];

/**
 * The steps of a workflow that a kind of target cannot run. Without a kind there is no machine, so a step that needs
 * one cannot run at all. Management steps run everywhere, because they name what they are about.
 */
export const unsupportedSteps = (
  definition: AutomationDefinition,
  needsOf: NeedsOf,
  kind: WorkflowTargetKind | null,
): UnsupportedStep[] => {
  const unsupported: UnsupportedStep[] = [];
  visitAutomationSteps(definition.spec.steps, (step, block) => {
    if (!("uses" in step) || isManagementStep(step.uses)) return;
    const { id, uses } = step;
    const on = block ? machineTypeTargets[block.machineType] : kind;
    const needs = needsOf(uses);
    const found = {
      id,
      uses,
      ...(block && { machineType: block.machineType }),
    };
    if (on === null ? needs.length > 0 : !offersAll(on, needs))
      unsupported.push(found);
    else if (on !== null && waitsInVain(on, step))
      unsupported.push({ ...found, state: String(step.with.state) });
  });
  return unsupported;
};

/** Why a connected device does not take a step, by what it needs and by its values. */
const externalStepIssue = (
  { uses, with: input }: { uses: string; with: Record<string, unknown> },
  needsOf: NeedsOf,
) => {
  const isSupported = (command: unknown) =>
    typeof command === "string" &&
    offersAll("external-device", needsOf(command));
  if (!isSupported(uses))
    return `uses "${uses}", which this external device does not support.`;
  if (uses === "android.launchPackage" && typeof input.packageName !== "string")
    return "needs an explicit Android package name for an external device.";
  if (uses === "android.viewerCommand" && input.command === "rotate")
    return "requests display rotation, which external devices do not support.";
  if (uses !== "ai.run") return undefined;
  if (input.rawShellPolicy === "allowlisted")
    return "lets the AI agent run ADB shell commands, which it cannot do on an external device.";
  if (
    Array.isArray(input.capabilities) &&
    !input.capabilities.every(isSupported)
  )
    return "requests an AI capability unavailable on external devices.";
};

/** Why a workflow cannot run on a connected device, by its first such step. */
export const externalDefinitionIssue = (
  definition: AutomationDefinition,
  needsOf: NeedsOf,
): string | undefined => {
  let issue: string | undefined;
  visitAutomationSteps(definition.spec.steps, (step, block) => {
    if (issue || block || !("uses" in step) || isManagementStep(step.uses))
      return;
    const reason = externalStepIssue(step, needsOf);
    if (reason) issue = `Step "${step.id}" ${reason}`;
  });
  return issue;
};

export const workflowTargetKinds = [
  "device",
  "virtual-machine",
  "container-workspace",
  "container",
] as const satisfies readonly WorkflowTargetKind[];
