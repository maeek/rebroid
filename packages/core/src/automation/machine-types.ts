import {
  offersAll,
  type TargetCapability,
  type WorkflowTargetKind,
} from "./target-capabilities";

export const workflowMachineTypes = [
  "android",
  "docker",
  "virtual-machine",
  "container-workspace",
] as const;

export type WorkflowMachineType = (typeof workflowMachineTypes)[number];

/** The kind of target each type runs on. */
export const machineTypeTargets: Readonly<
  Record<WorkflowMachineType, WorkflowTargetKind>
> = {
  android: "device",
  docker: "container",
  "virtual-machine": "virtual-machine",
  "container-workspace": "container-workspace",
};

/** Whether a command with these needs works on a type. */
export const worksOnType = (
  type: WorkflowMachineType,
  needs: readonly TargetCapability[],
) => offersAll(machineTypeTargets[type], needs);

/** The type of machine that a workflow declares to run on a kind of target. */
export const targetMachineTypes = {
  device: "android",
  "virtual-machine": "virtual-machine",
  "container-workspace": "container-workspace",
  container: "docker",
} as const satisfies Record<WorkflowTargetKind, WorkflowMachineType>;

export const isWorkflowMachineType = (
  value: unknown,
): value is WorkflowMachineType =>
  workflowMachineTypes.some((type) => type === value);

/** What a type is called in the plural, in English messages and prompts. */
export const machineTypeNouns: Readonly<Record<WorkflowMachineType, string>> = {
  android: "Android",
  docker: "Docker containers",
  "virtual-machine": "virtual machines",
  "container-workspace": "container workspaces",
};

/** Says what a workflow of a type is for, in a message about something else. */
export const machineTypePurpose = (type: WorkflowMachineType) =>
  `This workflow is for ${machineTypeNouns[type]}`;

/** What one machine of a kind is called, in English messages. */
export const targetNouns: Readonly<Record<WorkflowTargetKind, string>> = {
  device: "a device",
  "virtual-machine": "a virtual machine",
  "container-workspace": "a container workspace",
  container: "a Docker container",
};

/** Why a workflow of a type cannot run on a kind of target. Null when it can. */
export const machineTypeIssue = (
  type: WorkflowMachineType,
  kind: WorkflowTargetKind,
): string | null =>
  machineTypeTargets[type] === kind
    ? null
    : `${machineTypePurpose(type)} and cannot run on ${targetNouns[kind]}.`;
