import type { AutomationRunEventType } from '@rebroid/core/contracts/automation-runs';

export interface AutomationRunEventInput {
  runId: string;
  ownerUserId: string;
  type: AutomationRunEventType;
  stepId?: string | null;
  parentStepId?: string | null;
  message?: string;
  data?: Record<string, unknown>;
}
