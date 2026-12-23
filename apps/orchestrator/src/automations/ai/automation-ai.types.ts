import type { ScreenPort } from '../../workflow-targets/contracts/screen-ports';
import type {
  AutomationCommandContext,
  AutomationCommandExecutor,
  AutomationTargetExecutor,
} from '../commands/automation-command.types';

export interface AutomationAiHarnessContext extends Pick<
  AutomationCommandContext,
  'abortSignal' | 'parentStepId' | 'recordOcrExchange'
> {
  screen: ScreenPort;
  canExecute: (uses: string) => boolean;
  runId: string;
  ownerUserId: string;
  stepId: string;
  executeCommand: AutomationCommandExecutor;
  withTarget: AutomationTargetExecutor;
}

type AutomationAiAgentMode = 'adaptive' | 'controller' | 'planned';
type AutomationAiRawShellPolicy = 'deny' | 'allowlisted';

export interface AutomationAiRunInput {
  prompt: string;
  conversation?: AutomationAiConversationMessage[];
  providerId?: string;
  modelId?: string;
  visionProviderId?: string;
  visionModelId?: string;
  clientMessageId?: string;
  maxActions: number;
  timeoutMs: number;
  capabilities?: string[];
  agentMode?: AutomationAiAgentMode;
  rawShellPolicy?: AutomationAiRawShellPolicy;
}

interface AutomationAiConversationMessage {
  role: 'user' | 'assistant';
  content: string;
}
