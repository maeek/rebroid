import type { PermissionId } from "../access/permissions";
import { visitAutomationSteps, type AutomationDefinition } from "./definition";

export type WorkflowTargetKind = "device" | "virtual-machine";

export type TargetCapability =
  "state" | "start" | "stop" | "restart" | "android";

/** What a workflow step can use on each kind of target. */
export const targetCapabilities: Readonly<
  Record<WorkflowTargetKind, readonly TargetCapability[]>
> = {
  device: ["android"],
  "virtual-machine": ["state", "start", "stop", "restart"],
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
  },
};

/** What a command needs when it declares nothing. */
export const undeclaredNeeds: readonly TargetCapability[] = ["android"];

export interface UnsupportedStep {
  id: string;
  uses: string;
}

/** The steps of a workflow that a target offering `offers` cannot run. */
export const unsupportedSteps = (
  definition: AutomationDefinition,
  needsOf: (uses: string) => readonly TargetCapability[],
  offers: readonly TargetCapability[],
): UnsupportedStep[] => {
  const unsupported: UnsupportedStep[] = [];
  visitAutomationSteps(definition.spec.steps, (step) => {
    if (!("uses" in step)) return;
    if (needsOf(step.uses).every((need) => offers.includes(need))) return;
    unsupported.push({ id: step.id, uses: step.uses });
  });
  return unsupported;
};

export const workflowTargetKinds = Object.keys(
  targetCapabilities,
) as WorkflowTargetKind[];

/** The kinds of target that can run every step of a workflow. */
export const kindsThatRun = (
  definition: AutomationDefinition,
  needsOf: (uses: string) => readonly TargetCapability[],
): WorkflowTargetKind[] =>
  workflowTargetKinds.filter(
    (kind) =>
      unsupportedSteps(definition, needsOf, targetCapabilities[kind]).length ===
      0,
  );

/**
 * For a workflow that no kind of target can run, the first step each kind
 * cannot run. Null when at least one kind runs all of it.
 */
export const targetConflict = (
  definition: AutomationDefinition,
  needsOf: (uses: string) => readonly TargetCapability[],
): Record<WorkflowTargetKind, UnsupportedStep> | null => {
  const conflict: Partial<Record<WorkflowTargetKind, UnsupportedStep>> = {};
  for (const kind of workflowTargetKinds) {
    const step = unsupportedSteps(
      definition,
      needsOf,
      targetCapabilities[kind],
    ).at(0);
    if (!step) return null;
    conflict[kind] = step;
  }
  return conflict as Record<WorkflowTargetKind, UnsupportedStep>;
};
