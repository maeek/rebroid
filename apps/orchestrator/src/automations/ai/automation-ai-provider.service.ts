import { Inject, Injectable } from '@nestjs/common';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { AutomationAiProviderModelRole } from '../../ai-provider/contracts/ai-provider';
import {
  AI_PROVIDER_RESOLVER,
  type AiProviderResolver,
} from '../../ai-provider/contracts/ai-provider-resolver.port';

@Injectable()
export class AutomationAiProviderService {
  constructor(
    @Inject(AI_PROVIDER_RESOLVER)
    private readonly providers: AiProviderResolver,
    private readonly features: FeatureFlagsService,
  ) {}

  async getProvider(
    providerId?: string,
    modelId?: string,
    role: AutomationAiProviderModelRole = 'controller',
  ) {
    this.features.assertEnabled('feature.ai');
    return this.providers.getProviderForExecution(providerId, modelId, role);
  }
}
