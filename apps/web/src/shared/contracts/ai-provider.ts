import type {
  AiModelCatalogProvider,
  AiProvider,
  AiProviderHealth,
  AiProviderModel,
  AiProviderModelDownload,
  AiProviderRemoteModel,
  OpenAiBillingIssue as BillingIssue
} from '@rebroid/core/contracts/ai-providers'

export type AutomationAiModelCatalogProvider = AiModelCatalogProvider
export type AutomationAiProviderHealth = AiProviderHealth
export type AutomationAiProvider = AiProvider
export type AutomationAiProviderModel = AiProviderModel
export type AutomationAiProviderModelDownload = AiProviderModelDownload
export type AutomationAiProviderRemoteModel = AiProviderRemoteModel
export type OpenAiBillingIssue = BillingIssue

export interface AiProviderBillingIssueEntry {
  providerId: string
  issue: OpenAiBillingIssue
}
