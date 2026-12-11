type AutomationAiProviderKind = 'openai' | 'openai-compatible' | 'ollama';

export type AutomationAiProviderProtocol =
  'openai-chat-completions' | 'ollama-native-chat';

export type AutomationAiProviderServerFlavor =
  'auto' | 'openai' | 'llama-cpp' | 'lemonade' | 'ollama';

export interface AutomationAiProvider {
  id: string;
  label: string;
  kind: AutomationAiProviderKind;
  protocol: AutomationAiProviderProtocol;
  serverFlavor: AutomationAiProviderServerFlavor;
  baseUrl: string;
  apiKey?: string | null;
  models: AutomationAiProviderModel[];
  enabled: boolean;
}

export interface AutomationAiProviderModel {
  id: string;
  label: string;
  roles: AutomationAiProviderModelRole[];
  settings: AutomationAiProviderModelSettings;
  enabled: boolean;
  defaultFor: AutomationAiProviderModelRole[];
  capabilities?: AutomationAiProviderModelCapabilities;
}

export const modelRoles = ['controller', 'planner', 'vision'] as const;
export type AutomationAiProviderModelRole = (typeof modelRoles)[number];

export interface AutomationAiProviderModelCapabilities {
  streaming?: boolean;
  structuredOutput?: boolean;
  tools?: boolean;
  vision?: boolean;
  reasoning?: boolean;
}

export type AutomationAiThinkingMode =
  'disabled' | 'bounded' | 'provider-default';

/** @public Named in the emitted declaration of normalizeDefaultModel. */
export interface AutomationAiProviderModelSettings {
  systemPrompt?: string | null;
  temperature?: number | null;
  topP?: number | null;
  topK?: number | null;
  numCtx?: number | null;
  repeatPenalty?: number | null;
  seed?: number | null;
  keepAlive?: string | null;
  thinkingMode?: AutomationAiThinkingMode | null;
  reasoningBudgetTokens?: number | null;
}

export interface AutomationAiProviderRemoteModel {
  id: string;
  label: string;
  family?: string;
  parameterSize?: string;
  quantizationLevel?: string;
  capabilities?: AutomationAiProviderModelCapabilities;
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

export class AiProviderConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiProviderConfigurationError';
  }
}
