import type { PermissionId } from "../access/permissions";
import { visitAutomationSteps, type AutomationDefinition } from "./definition";

export type WorkflowTargetKind = "device" | "virtual-machine" | "container";

/** The host stored for a container. Rebroid drives one engine. Never empty, which means a device. */
export const containerEngineHostId = "container-engine";

export type TargetCapability =
  "state" | "start" | "stop" | "restart" | "snapshots" | "exec" | "android";

/** What a workflow step can use on each kind of target. */
export const targetCapabilities: Readonly<
  Record<WorkflowTargetKind, readonly TargetCapability[]>
> = {
  device: ["android"],
  "virtual-machine": ["state", "start", "stop", "restart", "snapshots"],
  container: ["state", "start", "stop", "restart", "exec"],
};

/**
 * The permission a capability needs on each kind, besides what the command
 * itself requires. Android's commands list all of theirs.
 */
export const targetCapabilityPermissions: Readonly<
  Record<
    WorkflowTargetKind,
    Readonly<Partial<Record<TargetCapability, PermissionId>>>
  >
> = {
  device: {},
  "virtual-machine": {
    state: "virtual-machines:view",
    start: "virtual-machines:start",
    stop: "virtual-machines:stop",
    restart: "virtual-machines:restart",
    snapshots: "virtual-machines:manage-snapshots",
  },
  // `administratorOnlyTargets` guards containers: no permission stands for them.
  container: {},
};

/**
 * The states a workflow can wait for on each kind. `guest-agent`: the agent
 * inside the guest answers. `healthy`: the health check of a container passes.
 */
export const awaitedStates = {
  device: [],
  "virtual-machine": ["running", "shut-off", "guest-agent"],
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

/** What a command needs when it declares nothing. */
export const undeclaredNeeds: readonly TargetCapability[] = ["android"];

export interface UnsupportedStep {
  id: string;
  uses: string;
  /** Set when the step works, but waits for this state, which the kind does not have. */
  state?: string;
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

/** The steps of a workflow that a kind of target cannot run. */
export const unsupportedSteps = (
  definition: AutomationDefinition,
  needsOf: (uses: string) => readonly TargetCapability[],
  kind: WorkflowTargetKind,
): UnsupportedStep[] => {
  const offers = targetCapabilities[kind];
  const unsupported: UnsupportedStep[] = [];
  visitAutomationSteps(definition.spec.steps, (step) => {
    if (!("uses" in step)) return;
    const { id, uses } = step;
    if (!needsOf(uses).every((need) => offers.includes(need)))
      unsupported.push({ id, uses });
    else if (waitsInVain(kind, step))
      unsupported.push({ id, uses, state: String(step.with.state) });
  });
  return unsupported;
};

export const workflowTargetKinds = Object.keys(
  targetCapabilities,
) as WorkflowTargetKind[];
