import { permissionIds, type PermissionId } from "../access/permissions";
import {
  machineTypeIssue,
  machineTypePurpose,
  workflowMachineTypes,
} from "./machine-types";
import { workflowTargetKinds } from "./target-capabilities";

/**
 * What a run, a schedule or a webhook delivery says when Rebroid knows why it did not start or go on. They keep the
 * text, and the console reads the reason back from it to say it in its own language. So a text that changes stays
 * below, in `otherTexts`, for the records that already have it.
 */
export const runFailures = {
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
  containerReplaced:
    "The container was recreated or renamed after it was chosen.",
  containerProtected:
    "This container belongs to Rebroid, so workflows cannot use it.",
  containersUnidentified:
    "Rebroid cannot tell which containers are its own, so workflows cannot use containers.",
  containerBusy: "An automation run is already active for this container.",
  containerNotAllowed:
    "The owner of this workflow may not run it on containers. Only administrators can.",
  containerHostAccess:
    "Commands cannot run in this container because it has access to the host or to Rebroid's data.",
  containerPaused: "The container is paused.",
  containerNotRunning: "The container is not running.",
  tooManyCommands: "Too many container commands are running.",
  accountNotAllowed:
    "The owner of this workflow may not run it on this machine.",
} as const;

/** Refuses a run or a change that names the machine, whether it is gone, never was there or belongs to somebody else. */
export const virtualMachineNotFound = "Virtual machine was not found.";

export const deviceBusy = (deviceId: string) =>
  `An automation run is already active for target device "${deviceId}".`;

/** Why the owner may not run one step. Both names are ids, and the console shows them in words. */
export interface StepRefusal {
  uses: string;
  permission: PermissionId;
}

export const stepRefusedMessage = ({ uses, permission }: StepRefusal) =>
  `The owner of this workflow may not run "${uses}" on this machine: the permission ${permission} is missing.`;

const stepRefusedPattern =
  /^The owner of this workflow may not run "([\w.-]+)" on this machine: the permission ([\w:-]+) is missing\.$/;

const stepRefusalIn = (text: string): StepRefusal | null => {
  const [, uses, id] = stepRefusedPattern.exec(text) ?? [];
  const permission = permissionIds.find((known) => known === id);
  return uses && permission ? { uses, permission } : null;
};

export const commandExitMessage = (exitCode: number) =>
  `The command ended with exit code ${exitCode}.`;

export const commandOutputWithheld = (exitCode: number) =>
  `The command ended with exit code ${exitCode}. Its output was not saved, because Rebroid could not confirm that the account may still use containers.`;

export const commandTimeoutMessage = (timeoutMs: number) =>
  `The command timed out after ${timeoutMs / 1_000} s. It may still be running in the container.`;

export const containerChangeUncertain = (subject: string) =>
  `${subject} may have run: the answer of the container engine was lost. Rebroid does not repeat it.`;

export const containerChangeUnanswered = (subject: string, timeoutMs: number) =>
  `${subject} may have run: the step timed out after ${timeoutMs / 1_000} s, before the container engine answered. Rebroid does not repeat it.`;

const featureOffPrefix = "Skipped (feature_disabled): ";

/** What a schedule keeps about a tick that was skipped because its kind of machine is off. */
export const featureOffSkip = (message: string) =>
  `${featureOffPrefix}${message}`;

type FixedReason = keyof typeof runFailures | "wrongType";

const otherTexts: readonly (readonly [string, FixedReason])[] = [
  [virtualMachineNotFound, "virtualMachineLost"],
  ...workflowMachineTypes.flatMap((type) => [
    ...workflowTargetKinds.flatMap((kind) => {
      const issue = machineTypeIssue(type, kind);
      return issue ? [[issue, "wrongType"] as const] : [];
    }),
    // What the engine called a Docker container before.
    [
      `${machineTypePurpose(type)} and cannot run on a container.`,
      "wrongType",
    ] as const,
  ]),
];

const fixed = new Map<string, FixedReason>([
  ...Object.entries(runFailures).map(
    ([reason, text]) => [text, reason as keyof typeof runFailures] as const,
  ),
  ...otherTexts,
]);

/** Texts that name what they are about. A group holds the number that the reason comes with. */
const patterns = [
  [
    "deviceLost",
    /^(?:Android application ".+" was|Device ".+" was|Target device was|External device) not found\.$/,
  ],
  [
    "deviceBusy",
    /^An automation run is already active for target device ".+"\.$/,
  ],
  ["exitCode", /^The command ended with exit code (-?\d+)\.$/],
  ["withheld", /^The command ended with exit code (-?\d+)\. Its output /],
  ["timeout", /^The command timed out after ([\d.]+) s\. /],
  ["unanswered", /^.+ may have run: the step timed out after ([\d.]+) s, /],
  ["uncertain", /^.+ may have run: the answer of the container engine /],
] as const;

type NumberedReason = FixedReason | (typeof patterns)[number][0];

export type RunFailureReason = NumberedReason | "permissionMissing";

/** What a stored text says: a reason with its number, 0 without one, or the step that the owner may not run. */
export type RunFailure =
  | { reason: NumberedReason; value: number }
  | {
      reason: "permissionMissing";
      value: 0;
      step: string;
      permission: PermissionId;
    };

/** Every reason, for a test that the console has words for each. */
export const runFailureReasons: readonly RunFailureReason[] = [
  ...new Set([
    ...fixed.values(),
    ...patterns.map(([reason]) => reason),
    "permissionMissing" as const,
  ]),
];

/** The failure of a step that the owner may not run. */
export const stepRefusalFailure = ({ uses, permission }: StepRefusal) =>
  ({
    reason: "permissionMissing",
    value: 0,
    step: uses,
    permission,
  }) as const satisfies RunFailure;

/** Names the failure in a text that Rebroid wrote, with its number if it has one. Null for any other failure. */
export const runFailureOf = (message: string): RunFailure | null => {
  const text = message.startsWith(featureOffPrefix)
    ? message.slice(featureOffPrefix.length)
    : message.trim();
  const reason = fixed.get(text);
  if (reason) return { reason, value: 0 };
  for (const [name, pattern] of patterns) {
    const match = pattern.exec(text);
    if (match) return { reason: name, value: Number(match[1] ?? 0) };
  }
  const refusal = stepRefusalIn(text);
  return refusal && stepRefusalFailure(refusal);
};
