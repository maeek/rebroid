import {
  targetCapabilities,
  type TargetCapability,
  type WorkflowTargetKind,
} from "./target-capabilities";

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

/** What a step can use on a machine of a type. */
export const machineTypeOffers = (
  type: WorkflowMachineType,
): readonly TargetCapability[] => {
  const kind = machineTypeTargets[type];
  return kind ? targetCapabilities[kind] : [];
};

/** Whether a command with these needs works on a type. */
export const worksOnType = (
  type: WorkflowMachineType,
  needs: readonly string[],
) => {
  const offers: readonly string[] = machineTypeOffers(type);
  return needs.every((need) => offers.includes(need));
};

export const isWorkflowMachineType = (
  value: unknown,
): value is WorkflowMachineType =>
  workflowMachineTypes.some((type) => type === value);

/** What a type is called in the plural, in English messages and prompts. */
export const machineTypeNouns: Readonly<Record<WorkflowMachineType, string>> = {
  android: "Android",
  docker: "Docker containers",
  "virtual-machine": "virtual machines",
};

/** Says what a workflow of a type is for, in a message about something else. */
export const machineTypePurpose = (type: WorkflowMachineType) =>
  `This workflow is for ${machineTypeNouns[type]}`;

/** Why a workflow of a type cannot run on a kind of target. Null when it can. */
export const machineTypeIssue = (
  type: WorkflowMachineType,
  target: { kind: WorkflowTargetKind; noun: string },
): string | null =>
  machineTypeTargets[type] === target.kind
    ? null
    : `${machineTypePurpose(type)} and cannot run on ${target.noun}.`;
