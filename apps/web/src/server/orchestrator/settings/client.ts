import {
  aiModelCatalogProviderSchema,
  aiProviderHealthSchema,
  aiProviderModelDownloadSchema,
  aiProviderModelSchema,
  aiProviderRemoteModelSchema,
  aiProviderSchema,
  type AiProviderHealthQuery,
  type CreateAiProvider,
  type CreateAiProviderModel,
  type DownloadAiProviderModel,
  type UpdateAiProvider
} from '@rebroid/core/contracts/ai-providers'
import {
  featureDisableImpactSchema,
  featureFlagManifestSchema,
  usageSetupSchema
} from '@rebroid/core/contracts/feature-flags'
import {
  orchestratorSettingsSchema,
  type UpdateOrchestratorSettings
} from '@rebroid/core/contracts/orchestrator-settings'
import { z } from 'zod'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, requestVoid } from '../request'
import { clearFeatureManifest } from './feature-manifest-cache'
import type {
  ApplyUsageSetup,
  FeatureFlagChange,
  FeatureFlagKey,
  UpdateFeatureFlags
} from '@/shared/contracts/feature-flags'

export const orchestratorSettingsClient = {
  getSettings() {
    return emptyRequest('/settings', orchestratorSettingsSchema)
  },

  updateSettings(input: UpdateOrchestratorSettings) {
    return jsonRequest('/settings', 'PATCH', input, orchestratorSettingsSchema)
  },

  resetSettings() {
    return emptyRequest('/settings/reset', orchestratorSettingsSchema, { method: 'POST' })
  },

  getFeatures() {
    return emptyRequest('/features', featureFlagManifestSchema)
  },

  // A change that fails may still have landed, so every flag change forgets the shared manifest.
  updateFeatures(input: UpdateFeatureFlags) {
    return jsonRequest('/features', 'PATCH', input, featureFlagManifestSchema).finally(clearFeatureManifest)
  },

  refreshFeatureSupport() {
    return emptyRequest('/features/support/refresh', featureFlagManifestSchema, { method: 'POST' }).finally(
      clearFeatureManifest
    )
  },

  previewFeatureImpact(changes: FeatureFlagChange[]) {
    return jsonRequest('/features/impact', 'POST', { changes }, featureDisableImpactSchema)
  },

  retryFeatureSynchronization(key: FeatureFlagKey) {
    return emptyRequest(`/features/${encodePathSegment(key)}/synchronization/retry`, featureFlagManifestSchema, {
      method: 'POST'
    }).finally(clearFeatureManifest)
  },

  getUsageSetup() {
    return emptyRequest('/features/usage-setup', usageSetupSchema)
  },

  applyUsageSetup(input: ApplyUsageSetup) {
    return jsonRequest('/features/usage-setup', 'POST', input, featureFlagManifestSchema).finally(clearFeatureManifest)
  },

  listAiProviders(signal?: AbortSignal) {
    return emptyRequest('/settings/ai-providers', z.array(aiProviderSchema), { signal })
  },

  createAiProvider(input: CreateAiProvider) {
    return jsonRequest('/settings/ai-providers', 'POST', input, aiProviderSchema)
  },

  checkAiProviderCandidateHealth(input: CreateAiProvider) {
    return jsonRequest('/settings/ai-providers/health', 'POST', input, aiProviderHealthSchema)
  },

  updateAiProvider(providerId: string, input: UpdateAiProvider) {
    return jsonRequest(`/settings/ai-providers/${encodePathSegment(providerId)}`, 'PATCH', input, aiProviderSchema)
  },

  deleteAiProvider(providerId: string) {
    return requestVoid(`/settings/ai-providers/${encodePathSegment(providerId)}`, { method: 'DELETE' })
  },

  checkAiProviderHealth(providerId: string, modelId?: string, role?: AiProviderHealthQuery['role']) {
    const params = new URLSearchParams()
    if (modelId) params.set('modelId', modelId)
    if (role) params.set('role', role)
    const query = params.size > 0 ? `?${params.toString()}` : ''
    return emptyRequest(
      `/settings/ai-providers/${encodePathSegment(providerId)}/health${query}`,
      aiProviderHealthSchema
    )
  },

  listAiProviderRemoteModels(providerId: string) {
    return emptyRequest(
      `/settings/ai-providers/${encodePathSegment(providerId)}/remote-models`,
      z.array(aiProviderRemoteModelSchema)
    )
  },

  createAiProviderModel(providerId: string, input: CreateAiProviderModel) {
    return jsonRequest(
      `/settings/ai-providers/${encodePathSegment(providerId)}/models`,
      'POST',
      input,
      aiProviderModelSchema
    )
  },

  downloadAiProviderModel(providerId: string, input: DownloadAiProviderModel) {
    return jsonRequest(
      `/settings/ai-providers/${encodePathSegment(providerId)}/models/download`,
      'POST',
      input,
      aiProviderModelDownloadSchema
    )
  },

  listActiveAiProviderModelDownloads(providerId: string) {
    return emptyRequest(
      `/settings/ai-providers/${encodePathSegment(providerId)}/models/downloads`,
      z.array(aiProviderModelDownloadSchema)
    )
  },

  getAiProviderModelDownload(providerId: string, downloadId: string) {
    return emptyRequest(
      `/settings/ai-providers/${encodePathSegment(providerId)}/models/downloads/${encodePathSegment(downloadId)}`,
      aiProviderModelDownloadSchema
    )
  },

  listAiModelCatalog() {
    return emptyRequest('/settings/ai-model-catalog', z.array(aiModelCatalogProviderSchema))
  }
}
