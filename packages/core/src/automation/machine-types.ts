import type { WorkflowTargetKind } from "./target-capabilities";

export const workflowMachineTypes = [
  "android",
  "docker",
  "virtual-machine",
] as const;

export type WorkflowMachineType = (typeof workflowMachineTypes)[number];

/** The kind of target each type runs on. Null: not available yet. */
export const machineTypeTargets: Readonly<
  Record<WorkflowMachineType, WorkflowTargetKind | null>
> = {
  android: "device",
  docker: null,
  "virtual-machine": "virtual-machine",
};

export const availableMachineTypes = workflowMachineTypes.filter(
  (type) => machineTypeTargets[type] !== null,
);

export const isWorkflowMachineType = (
  value: unknown,
): value is WorkflowMachineType =>
  workflowMachineTypes.some((type) => type === value);
