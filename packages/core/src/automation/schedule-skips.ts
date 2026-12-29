import { machineTypeIssue, workflowMachineTypes } from "./machine-types";

/** Why a machine cannot take a run now. A schedule or webhook delivery that starts no run keeps the text. */
export const machineUnavailable = {
  androidOff: "Android is turned off, so its devices cannot run workflows.",
  virtualMachinesOff:
    "Virtual machines are turned off, so they cannot run workflows.",
  virtualMachineLost:
    "The virtual machine was deleted, or it no longer belongs to the owner of this workflow.",
  hostRemoved: "The host of the virtual machine was removed from Rebroid.",
  hostAway: "The host of the virtual machine is not connected.",
  virtualMachineBusy:
    "An automation run is already active for this virtual machine.",
  containerWorkspacesOff:
    "Container workspaces are turned off, so they cannot run workflows.",
  containerWorkspaceLost:
    "The container workspace was deleted, or it no longer belongs to the owner of this workflow.",
  containerWorkspaceBusy:
    "An automation run is already active for this container workspace.",
  dockerOff:
    "Docker is turned off or not available, so containers cannot run workflows.",
  containerEngineAway: "The container engine does not answer.",
  containerLost: "There is no container with this name.",
  containerProtected:
    "This container belongs to Rebroid, so workflows cannot use it.",
  containersUnidentified:
    "Rebroid cannot tell which containers are its own, so workflows cannot use containers.",
  containerBusy: "An automation run is already active for this container.",
  containerNotAllowed:
    "The owner of this workflow may not run it on containers. Only administrators can.",
  accountNotAllowed:
    "The owner of this workflow may not run it on this machine.",
} as const;

/** Refuses a run or a change that names the machine, whether it is gone, never was there or belongs to somebody else. */
export const virtualMachineNotFound = "Virtual machine was not found.";

const lostVirtualMachines: ReadonlySet<string> = new Set([
  virtualMachineNotFound,
  machineUnavailable.virtualMachineLost,
  machineUnavailable.hostRemoved,
]);

/** Whether a refusal means that the account has no such virtual machine. */
export const isLostVirtualMachine = (message: string) =>
  lostVirtualMachines.has(message);

export const deviceBusy = (deviceId: string) =>
  `An automation run is already active for target device "${deviceId}".`;

const featureOffPrefix = "Skipped (feature_disabled): ";

/** What a schedule keeps about a tick that was skipped because its kind of machine is off. */
export const featureOffSkip = (message: string) =>
  `${featureOffPrefix}${message}`;

const targets = [
  { kind: "device", noun: "a device" },
  { kind: "virtual-machine", noun: "a virtual machine" },
  { kind: "container-workspace", noun: "a container workspace" },
  { kind: "container", noun: "a container" },
] as const;

const reasons = new Map<string, keyof typeof machineUnavailable | "wrongType">([
  ...Object.entries(machineUnavailable).map(
    ([reason, message]) =>
      [message, reason as keyof typeof machineUnavailable] as const,
  ),
  ...workflowMachineTypes.flatMap((type) =>
    targets.flatMap((target) => {
      const issue = machineTypeIssue(type, target);
      return issue ? [[issue, "wrongType"] as const] : [];
    }),
  ),
]);

const devicePatterns = [
  [
    "deviceLost",
    /^(Android application ".+" was|Device ".+" was|Target device was|External device) not found\.$/,
  ],
  [
    "deviceBusy",
    /^An automation run is already active for target device ".+"\.$/,
  ],
] as const;

/** Names the reason in the text that a schedule keeps, for translation. Null for any other failure. */
export const scheduleSkipReason = (message: string) => {
  const text = message.startsWith(featureOffPrefix)
    ? message.slice(featureOffPrefix.length)
    : message;
  return (
    reasons.get(text) ??
    devicePatterns.find(([, pattern]) => pattern.test(text))?.[0] ??
    null
  );
};

export type ScheduleSkipReason = NonNullable<
  ReturnType<typeof scheduleSkipReason>
>;
