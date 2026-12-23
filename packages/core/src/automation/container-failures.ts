import { machineUnavailable } from "./schedule-skips";

/** What a run says about a container that cannot do what was asked. */
export const containerFailures = {
  lost: machineUnavailable.containerLost,
  protected: machineUnavailable.containerProtected,
  unidentified: machineUnavailable.containersUnidentified,
  engineAway: machineUnavailable.containerEngineAway,
  dockerOff: machineUnavailable.dockerOff,
  replaced: "The container was recreated or renamed after it was chosen.",
  hostAccess:
    "Commands cannot run in this container because it has access to the host or to Rebroid's data.",
  paused: "The container is paused.",
  notRunning: "The container is not running.",
  tooMany: "Too many container commands are running.",
} as const;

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

const fixed = new Map<string, keyof typeof containerFailures>(
  Object.entries(containerFailures).map(([reason, text]) => [
    text,
    reason as keyof typeof containerFailures,
  ]),
);

const patterns = [
  ["exitCode", /^The command ended with exit code (-?\d+)\.$/],
  ["withheld", /^The command ended with exit code (-?\d+)\. Its output /],
  ["timeout", /^The command timed out after ([\d.]+) s\. /],
  ["unanswered", /^.+ may have run: the step timed out after ([\d.]+) s, /],
  ["uncertain", /^.+ may have run: the answer of the container engine /],
] as const;

export type ContainerFailureReason =
  keyof typeof containerFailures | (typeof patterns)[number][0];

/** Names the failure in the text that a run keeps, for translation. Null for any other failure. */
export const containerFailure = (
  text: string,
): { reason: ContainerFailureReason; value: number } | null => {
  const reason = fixed.get(text);
  if (reason) return { reason, value: 0 };
  for (const [name, pattern] of patterns) {
    const match = pattern.exec(text);
    if (match) return { reason: name, value: Number(match[1] ?? 0) };
  }
  return null;
};
