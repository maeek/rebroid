'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPermission } from '@/shared/permissions/permissions'
import { getCurrentUserContext } from '../current-user'
import { revalidateOrchestratorSettingsPage } from '../shared'
import { aiModelRole, aiProviderInput, aiProviderModelInput, featureFlagsInput, providerTarget } from './action-input'
import { orchestratorSettingsClient } from './client'
import type { AutomationAiProvider, AutomationAiProviderModel } from '@/shared/contracts/ai-provider'
import type { UpdateFeatureFlags } from '@/shared/contracts/feature-flags'

const providerUpdateInput = providerTarget.extend({ input: aiProviderInput.partial() })
const providerHealthInput = providerTarget.extend({
  modelId: z.string().max(120).optional(),
  role: aiModelRole.optional()
})
const modelCreateInput = providerTarget.extend({ input: aiProviderModelInput })
const modelDownloadInput = providerTarget.extend({
  input: z.strictObject({ modelId: z.string().min(1).max(120), label: z.string().max(160).optional() })
})
const modelDownloadTarget = providerTarget.extend({ downloadId: actionId })

const requireAutomationAiRunUser = async () => {
  const user = await getCurrentUserContext()
  if (!hasPermission(user.permissions, 'automations:run-ai')) {
    throw new PublicActionError('You do not have permission to use automation AI.', { code: 'forbidden', status: 403 })
  }
  return user
}

export const getOrchestratorSettingsAction = async () => {
  await requireAdmin()
  return orchestratorSettingsClient.getSettings()
}

/** Returns a result so a refusal keeps its message and the devices that cause it in production builds. */
export const updateFeatureFlagsAction = async (request: UpdateFeatureFlags) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(featureFlagsInput, request)
      const admin = await requireAdmin()
      const before = await orchestratorSettingsClient.getFeatures()
      const result = await orchestratorSettingsClient.updateFeatures(input)
      const previous = new Map(before.features.map(feature => [feature.key, feature.enabled]))
      const changes = result.features
        .filter(feature => previous.get(feature.key) !== feature.enabled)
        .map(feature => ({ key: feature.key, from: previous.get(feature.key), to: feature.enabled }))

      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: admin.name || admin.username || admin.id,
        category: 'settings',
        action: 'settings.features.update',
        resourceType: 'feature_flags',
        details: { changes }
      })
      revalidateOrchestratorSettingsPage()
      return result
    },
    { fallbackMessage: 'Could not update the feature.', logLabel: 'updateFeatureFlagsAction failed' }
  )

export const listAutomationAiProvidersAction = async () => {
  await requireAdmin()
  return orchestratorSettingsClient.listAiProviders()
}

export const createAutomationAiProviderAction = async (request: AutomationAiProvider) => {
  const input = parseActionInput(aiProviderInput, request)
  const admin = await requireAdmin()
  const result = await orchestratorSettingsClient.createAiProvider(input)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: admin.name || admin.username || admin.id,
    category: 'settings',
    action: 'settings.ai_provider.create',
    resourceType: 'ai_provider',
    resourceId: result.id
  })
  revalidateOrchestratorSettingsPage()
  return result
}

export const checkAutomationAiProviderCandidateHealthAction = async (request: AutomationAiProvider) => {
  const input = parseActionInput(aiProviderInput, request)
  await requireAdmin()
  return orchestratorSettingsClient.checkAiProviderCandidateHealth(input)
}

export const updateAutomationAiProviderAction = async (
  requestedProviderId: string,
  request: Partial<AutomationAiProvider>
) => {
  const { providerId, input } = parseActionInput(providerUpdateInput, {
    providerId: requestedProviderId,
    input: request
  })
  const admin = await requireAdmin()
  const result = await orchestratorSettingsClient.updateAiProvider(providerId, input)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: admin.name || admin.username || admin.id,
    category: 'settings',
    action: 'settings.ai_provider.update',
    resourceType: 'ai_provider',
    resourceId: result.id
  })
  revalidateOrchestratorSettingsPage()
  return result
}

export const deleteAutomationAiProviderAction = async (requestedProviderId: string) => {
  const { providerId } = parseActionInput(providerTarget, { providerId: requestedProviderId })
  const admin = await requireAdmin()
  await orchestratorSettingsClient.deleteAiProvider(providerId)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: admin.name || admin.username || admin.id,
    category: 'settings',
    action: 'settings.ai_provider.delete',
    resourceType: 'ai_provider',
    resourceId: providerId
  })
  revalidateOrchestratorSettingsPage()
}

export const checkAutomationAiProviderHealthAction = async (
  requestedProviderId: string,
  requestedModelId?: string,
  requestedRole?: 'controller' | 'planner' | 'vision'
) => {
  const { providerId, modelId, role } = parseActionInput(providerHealthInput, {
    providerId: requestedProviderId,
    modelId: requestedModelId,
    role: requestedRole
  })
  await requireAutomationAiRunUser()
  return orchestratorSettingsClient.checkAiProviderHealth(providerId, modelId, role)
}

export const listAutomationAiProviderRemoteModelsAction = async (requestedProviderId: string) => {
  const { providerId } = parseActionInput(providerTarget, { providerId: requestedProviderId })
  await requireAdmin()
  return orchestratorSettingsClient.listAiProviderRemoteModels(providerId)
}

export const createAutomationAiProviderModelAction = async (
  requestedProviderId: string,
  request: AutomationAiProviderModel
) => {
  const { providerId, input } = parseActionInput(modelCreateInput, { providerId: requestedProviderId, input: request })
  const admin = await requireAdmin()
  const result = await orchestratorSettingsClient.createAiProviderModel(providerId, input)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: admin.name || admin.username || admin.id,
    category: 'settings',
    action: 'settings.ai_provider_model.create',
    resourceType: 'ai_provider',
    resourceId: providerId,
    details: { modelId: result.id }
  })
  revalidateOrchestratorSettingsPage()
  return result
}

export const downloadAutomationAiProviderModelAction = async (
  requestedProviderId: string,
  request: { modelId: string; label?: string }
) => {
  const { providerId, input } = parseActionInput(modelDownloadInput, {
    providerId: requestedProviderId,
    input: request
  })
  const admin = await requireAdmin()
  const result = await orchestratorSettingsClient.downloadAiProviderModel(providerId, input)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: admin.name || admin.username || admin.id,
    category: 'settings',
    action: 'settings.ai_provider_model.download',
    resourceType: 'ai_provider',
    resourceId: providerId,
    details: { modelId: input.modelId }
  })
  revalidateOrchestratorSettingsPage()
  return result
}

export const getAutomationAiProviderModelDownloadAction = async (
  requestedProviderId: string,
  requestedDownloadId: string
) => {
  const { providerId, downloadId } = parseActionInput(modelDownloadTarget, {
    providerId: requestedProviderId,
    downloadId: requestedDownloadId
  })
  await requireAdmin()
  return orchestratorSettingsClient.getAiProviderModelDownload(providerId, downloadId)
}

export const listAutomationAiModelCatalogAction = async () => {
  await requireAutomationAiRunUser()
  return orchestratorSettingsClient.listAiModelCatalog()
}
