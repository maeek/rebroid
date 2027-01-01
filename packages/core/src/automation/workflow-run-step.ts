import type { AutomationCommandOutputMetadata } from "./definition";

/**
 * Runs another workflow of the same account and waits for it. The engine does this step itself, on no machine, so it
 * is not in the list of commands.
 */
export const workflowRunUses = "workflow.run";

export const workflowRunOutputs: readonly AutomationCommandOutputMetadata[] = [
  {
    key: "runId",
    label: "Run",
    type: "string",
    description: "Id of the run. Empty when the workflow could not start.",
  },
  {
    key: "status",
    label: "Status",
    type: "string",
    description: "success, failed, canceled, or busy.",
  },
  {
    key: "error",
    label: "Error",
    type: "string",
    description: "Why the workflow failed. Empty when it succeeded.",
  },
];
