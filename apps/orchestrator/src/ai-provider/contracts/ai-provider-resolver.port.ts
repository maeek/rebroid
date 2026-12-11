import type {
  AutomationAiProvider,
  AutomationAiProviderModel,
  AutomationAiProviderModelRole,
} from './ai-provider';

/** Resolves the configured provider and model that should serve a request. */
export interface AiProviderResolver {
  getProviderForExecution(
    providerId?: string,
    modelId?: string,
    role?: AutomationAiProviderModelRole,
  ): Promise<{
    provider: AutomationAiProvider;
    model: AutomationAiProviderModel;
  }>;
}

export const AI_PROVIDER_RESOLVER = Symbol('AI_PROVIDER_RESOLVER');
