import {
  adHocStepAutomationIdPrefix,
  type MachineRunDriver,
} from '@rebroid/core/contracts/automation-runs';

/** Every run without a stored workflow: device-agent prompts and single-step trials. */
export const adHocAutomationIdPrefix = 'ephemeral-';
export const adHocAiAutomationIdPrefix = `${adHocAutomationIdPrefix}ai-`;

/** What drives the machine of a run. Only an assistant over MCP runs loose steps with an API token. */
export const machineRunDriverOf = ({
  automationId,
  apiTokenId,
}: {
  automationId: string;
  apiTokenId?: string | null;
}): MachineRunDriver => {
  if (automationId.startsWith(adHocAiAutomationIdPrefix)) return 'ai-agent';
  return automationId.startsWith(adHocStepAutomationIdPrefix) && apiTokenId
    ? 'assistant'
    : 'workflow';
};
