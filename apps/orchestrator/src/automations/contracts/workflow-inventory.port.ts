export const WORKFLOW_INVENTORY = Symbol('WORKFLOW_INVENTORY');

/** How many workflows exist, for the setup-screen restore check. */
export interface WorkflowInventoryPort {
  countWorkflows(): Promise<number>;
}
