import type { ManagementAction } from "./action";
import { managementActions } from "./actions.generated";

/** What is known about a management step. Undefined for one that this release does not have. */
export const managementAction = (uses: string): ManagementAction | undefined =>
  Object.hasOwn(managementActions, uses) ? managementActions[uses] : undefined;
