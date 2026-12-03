import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, requestVoid } from '../request'
import type {
  AutomationAiModelCatalogProvider,
  AutomationAiProvider,
  AutomationAiProviderHealth,
  AutomationAiProviderModel,
  AutomationAiProviderModelDownload,
  AutomationAiProviderRemoteModel
} from '@/shared/contracts/ai-provider'
import type { FeatureFlagManifest, UpdateFeatureFlags } from '@/shared/contracts/feature-flags'
import type { OrchestratorSettingsResponse } from '@/shared/contracts/ui-settings'
import type { RuntimeUiSettingsPatch } from '@/shared/model/settings/orchestrator-ui-settings'

export const orchestratorSettingsClient = {
  getSettings() {
    return emptyRequest<OrchestratorSettingsResponse>('/settings')
  },

  updateSettings(input: Omit<RuntimeUiSettingsPatch, 'removeDataOnDelete'>) {
    return jsonRequest<OrchestratorSettingsResponse>('/settings', 'PATCH', input)
  },

  resetSettings() {
    return emptyRequest<OrchestratorSettingsResponse>('/settings/reset', { method: 'POST' })
  },

  getFeatures() {
    return emptyRequest<FeatureFlagManifest>('/features')
  },

  updateFeatures(input: UpdateFeatureFlags) {
    return jsonRequest<FeatureFlagManifest>('/features', 'PATCH', input)
  },

  listAiProviders(signal?: AbortSignal) {
    return emptyRequest<AutomationAiProvider[]>('/settings/ai-providers', { signal })
  },

  createAiProvider(input: AutomationAiProvider) {
    return jsonRequest<AutomationAiProvider>('/settings/ai-providers', 'POST', input)
  },

  checkAiProviderCandidateHealth(input: AutomationAiProvider) {
    return jsonRequest<AutomationAiProviderHealth>('/settings/ai-providers/health', 'POST', input)
  },

  updateAiProvider(providerId: string, input: Partial<AutomationAiProvider>) {
    return jsonRequest<AutomationAiProvider>(`/settings/ai-providers/${encodePathSegment(providerId)}`, 'PATCH', input)
  },

  deleteAiProvider(providerId: string) {
    return requestVoid(`/settings/ai-providers/${encodePathSegment(providerId)}`, { method: 'DELETE' })
  },

  checkAiProviderHealth(providerId: string, modelId?: string, role?: 'controller' | 'planner' | 'vision') {
    const params = new URLSearchParams()
    if (modelId) params.set('modelId', modelId)
    if (role) params.set('role', role)
    const query = params.size > 0 ? `?${params.toString()}` : ''
    return emptyRequest<AutomationAiProviderHealth>(
      `/settings/ai-providers/${encodePathSegment(providerId)}/health${query}`
    )
  },

  listAiProviderRemoteModels(providerId: string) {
    return emptyRequest<AutomationAiProviderRemoteModel[]>(
      `/settings/ai-providers/${encodePathSegment(providerId)}/remote-models`
    )
  },

  createAiProviderModel(providerId: string, input: AutomationAiProviderModel) {
    return jsonRequest<AutomationAiProviderModel>(
      `/settings/ai-providers/${encodePathSegment(providerId)}/models`,
      'POST',
      input
    )
  },

  downloadAiProviderModel(providerId: string, input: { modelId: string; label?: string }) {
    return jsonRequest<AutomationAiProviderModelDownload>(
      `/settings/ai-providers/${encodePathSegment(providerId)}/models/download`,
      'POST',
      input
    )
  },

  listActiveAiProviderModelDownloads(providerId: string) {
    return emptyRequest<AutomationAiProviderModelDownload[]>(
      `/settings/ai-providers/${encodePathSegment(providerId)}/models/downloads`
    )
  },

  getAiProviderModelDownload(providerId: string, downloadId: string) {
    return emptyRequest<AutomationAiProviderModelDownload>(
      `/settings/ai-providers/${encodePathSegment(providerId)}/models/downloads/${encodePathSegment(downloadId)}`
    )
  },

  listAiModelCatalog() {
    return emptyRequest<AutomationAiModelCatalogProvider[]>('/settings/ai-model-catalog')
  }
}
