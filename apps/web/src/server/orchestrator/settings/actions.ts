'use server'

import { aiProviderHealthQuerySchema, downloadAiProviderModelSchema } from '@rebroid/core/contracts/ai-providers'
import { featureFlagChangesSchema, updateFeatureFlagsSchema } from '@rebroid/core/contracts/feature-flags'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { assertPermission, forbiddenError } from '@/server/auth/permission-errors'
import { findSetupAdministrator } from '@/server/backups/setup-administrator'
import { getCurrentUserContext } from '../current-user'
import { revalidateOrchestratorSettingsPage } from '../shared'
import { aiProviderInput, aiProviderModelInput, featureKeyInput, providerTarget, usageSetupInput } from './action-input'
import { orchestratorSettingsClient } from './client'
import type { AutomationAiProvider, AutomationAiProviderModel } from '@/shared/contracts/ai-provider'
import type {
  ApplyUsageSetup,
  FeatureFlagChange,
  FeatureFlagKey,
  UpdateFeatureFlags
} from '@/shared/contracts/feature-flags'

const providerUpdateInput = providerTarget.extend({ input: aiProviderInput.partial() })
const providerHealthInput = providerTarget.extend(aiProviderHealthQuerySchema.shape)
const modelCreateInput = providerTarget.extend({ input: aiProviderModelInput })
const modelDownloadInput = providerTarget.extend({ input: downloadAiProviderModelSchema })
const modelDownloadTarget = providerTarget.extend({ downloadId: actionId })

const requireAutomationAiRunUser = async () => {
  const user = await getCurrentUserContext()
  assertPermission(user.permissions, 'automations:run-ai', 'You do not have permission to use automation AI.')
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
      const input = parseActionInput(updateFeatureFlagsSchema, request)
      const admin = await requireAdmin()
      const before = await orchestratorSettingsClient.getFeatures()
      const result = await orchestratorSettingsClient.updateFeatures(input)
      const previous = new Map(before.features.map(feature => [feature.key, feature.enabled]))
      const changes = result.features
        .filter(feature => previous.get(feature.key) !== feature.enabled)
        .map(feature => ({ key: feature.key, from: previous.get(feature.key), to: feature.enabled }))

      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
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

/** Checks again what each feature needs, for example that the Docker socket is mounted and the engine answers. */
export const refreshFeatureSupportAction = async () =>
  runSafeAction(
    async () => {
      await requireAdmin()
      const result = await orchestratorSettingsClient.refreshFeatureSupport()
      revalidateOrchestratorSettingsPage()
      return result
    },
    { fallbackMessage: 'Could not check the features again.', logLabel: 'refreshFeatureSupportAction failed' }
  )

/** What turning features off would stop, for the confirmation before the change. */
export const previewFeatureImpactAction = async (changes: FeatureFlagChange[]) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(featureFlagChangesSchema, changes)
      await requireAdmin()
      return orchestratorSettingsClient.previewFeatureImpact(input)
    },
    { fallbackMessage: 'Could not check what the change stops.', logLabel: 'previewFeatureImpactAction failed' }
  )

export const retryFeatureSynchronizationAction = async (key: FeatureFlagKey) =>
  runSafeAction(
    async () => {
      const feature = parseActionInput(featureKeyInput, key)
      const admin = await requireAdmin()
      const result = await orchestratorSettingsClient.retryFeatureSynchronization(feature)

      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.features.retry',
        resourceType: 'feature_flags',
        resourceId: feature
      })
      revalidateOrchestratorSettingsPage()
      return result
    },
    { fallbackMessage: 'Could not retry the change.', logLabel: 'retryFeatureSynchronizationAction failed' }
  )

// Usage setup belongs to the initial administrator alone: the same rule as restoring a backup during setup.
const requireSetupAdministrator = async () => {
  const admin = await findSetupAdministrator()
  if (!admin) throw forbiddenError('Only the initial administrator can choose the usage.', 'errors.auth.adminRequired')
  return admin
}

export const refreshUsageSetupSupportAction = async () =>
  runSafeAction(
    async () => {
      await requireSetupAdministrator()
      await orchestratorSettingsClient.refreshFeatureSupport()
      return orchestratorSettingsClient.getUsageSetup()
    },
    { fallbackMessage: 'Could not check the services again.', logLabel: 'refreshUsageSetupSupportAction failed' }
  )

export const applyUsageSetupAction = async (request: Omit<ApplyUsageSetup, 'completedBy'>) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(usageSetupInput, request)
      const admin = await requireSetupAdministrator()
      const actorLabel = auditActorLabel(admin)
      const result = await orchestratorSettingsClient.applyUsageSetup({ ...input, completedBy: actorLabel })

      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel,
        category: 'settings',
        action: 'settings.usage-setup.apply',
        resourceType: 'feature_flags',
        details: { selection: input.selection }
      })
      revalidateOrchestratorSettingsPage()
      return result
    },
    { fallbackMessage: 'Could not save the usage.', logLabel: 'applyUsageSetupAction failed' }
  )

export const listAutomationAiProvidersAction = async () => {
  await requireAdmin()
  return orchestratorSettingsClient.listAiProviders()
}

export const createAutomationAiProviderAction = async (request: AutomationAiProvider) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(aiProviderInput, request)
      const admin = await requireAdmin()
      const result = await orchestratorSettingsClient.createAiProvider(input)
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.ai_provider.create',
        resourceType: 'ai_provider',
        resourceId: result.id
      })
      revalidateOrchestratorSettingsPage()
      return result
    },
    { fallbackMessage: 'Could not add the AI provider.', logLabel: 'createAutomationAiProviderAction failed' }
  )

export const checkAutomationAiProviderCandidateHealthAction = async (request: AutomationAiProvider) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(aiProviderInput, request)
      await requireAdmin()
      return orchestratorSettingsClient.checkAiProviderCandidateHealth(input)
    },
    {
      fallbackMessage: 'Could not check the AI provider.',
      logLabel: 'checkAutomationAiProviderCandidateHealthAction failed'
    }
  )

const updateAutomationAiProvider = async (requestedProviderId: string, request: Partial<AutomationAiProvider>) => {
  const { providerId, input } = parseActionInput(providerUpdateInput, {
    providerId: requestedProviderId,
    input: request
  })
  const admin = await requireAdmin()
  const result = await orchestratorSettingsClient.updateAiProvider(providerId, input)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: 'settings.ai_provider.update',
    resourceType: 'ai_provider',
    resourceId: result.id
  })
  revalidateOrchestratorSettingsPage()
  return result
}

export const updateAutomationAiProviderAction = async (providerId: string, request: Partial<AutomationAiProvider>) =>
  runSafeAction(() => updateAutomationAiProvider(providerId, request), {
    fallbackMessage: 'Could not update the AI provider.',
    logLabel: 'updateAutomationAiProviderAction failed'
  })

// All providers are stored in one settings record.
const oneProviderAtATime = { concurrency: 1 }

export const setAutomationAiProvidersEnabledAction = async (providerIds: string[], enabled: boolean) =>
  runBulk(
    providerIds,
    providerId =>
      runSafeAction(() => updateAutomationAiProvider(providerId, { enabled }), {
        fallbackMessage: 'Could not update the AI provider.',
        logLabel: 'setAutomationAiProvidersEnabledAction failed'
      }),
    oneProviderAtATime
  )

const deleteAutomationAiProvider = async (requestedProviderId: string) => {
  const { providerId } = parseActionInput(providerTarget, { providerId: requestedProviderId })
  const admin = await requireAdmin()
  await orchestratorSettingsClient.deleteAiProvider(providerId)
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: 'settings.ai_provider.delete',
    resourceType: 'ai_provider',
    resourceId: providerId
  })
  revalidateOrchestratorSettingsPage()
}

export const deleteAutomationAiProvidersAction = async (providerIds: string[]) =>
  runBulk(
    providerIds,
    providerId =>
      runSafeAction(() => deleteAutomationAiProvider(providerId), {
        fallbackMessage: 'Could not delete the AI provider.',
        logLabel: 'deleteAutomationAiProvidersAction failed'
      }),
    oneProviderAtATime
  )

export const checkAutomationAiProviderHealthAction = async (
  requestedProviderId: string,
  requestedModelId?: string,
  requestedRole?: 'controller' | 'planner' | 'vision'
) =>
  runSafeAction(
    async () => {
      const { providerId, modelId, role } = parseActionInput(providerHealthInput, {
        providerId: requestedProviderId,
        modelId: requestedModelId,
        role: requestedRole
      })
      await requireAutomationAiRunUser()
      return orchestratorSettingsClient.checkAiProviderHealth(providerId, modelId, role)
    },
    { fallbackMessage: 'Could not check the AI provider.', logLabel: 'checkAutomationAiProviderHealthAction failed' }
  )

/** Returns a result: a thrown error loses its message in production builds and shows as a React error code. */
export const listAutomationAiProviderRemoteModelsAction = async (requestedProviderId: string) =>
  runSafeAction(async () => {
    const { providerId } = parseActionInput(providerTarget, { providerId: requestedProviderId })
    await requireAdmin()
    return orchestratorSettingsClient.listAiProviderRemoteModels(providerId)
  })

export const createAutomationAiProviderModelAction = async (
  requestedProviderId: string,
  request: AutomationAiProviderModel
) =>
  runSafeAction(
    async () => {
      const { providerId, input } = parseActionInput(modelCreateInput, {
        providerId: requestedProviderId,
        input: request
      })
      const admin = await requireAdmin()
      const result = await orchestratorSettingsClient.createAiProviderModel(providerId, input)
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.ai_provider_model.create',
        resourceType: 'ai_provider',
        resourceId: providerId,
        details: { modelId: result.id }
      })
      revalidateOrchestratorSettingsPage()
      return result
    },
    { fallbackMessage: 'Could not add the model.', logLabel: 'createAutomationAiProviderModelAction failed' }
  )

export const downloadAutomationAiProviderModelAction = async (
  requestedProviderId: string,
  request: { modelId: string; label?: string }
) =>
  runSafeAction(
    async () => {
      const { providerId, input } = parseActionInput(modelDownloadInput, {
        providerId: requestedProviderId,
        input: request
      })
      const admin = await requireAdmin()
      const result = await orchestratorSettingsClient.downloadAiProviderModel(providerId, input)
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'settings',
        action: 'settings.ai_provider_model.download',
        resourceType: 'ai_provider',
        resourceId: providerId,
        details: { modelId: input.modelId }
      })
      revalidateOrchestratorSettingsPage()
      return result
    },
    { fallbackMessage: 'Could not download the model.', logLabel: 'downloadAutomationAiProviderModelAction failed' }
  )

export const getAutomationAiProviderModelDownloadAction = async (
  requestedProviderId: string,
  requestedDownloadId: string
) =>
  runSafeAction(
    async () => {
      const { providerId, downloadId } = parseActionInput(modelDownloadTarget, {
        providerId: requestedProviderId,
        downloadId: requestedDownloadId
      })
      await requireAdmin()
      return orchestratorSettingsClient.getAiProviderModelDownload(providerId, downloadId)
    },
    {
      fallbackMessage: 'Could not read the progress of the download.',
      logLabel: 'getAutomationAiProviderModelDownloadAction failed'
    }
  )

export const listAutomationAiModelCatalogAction = async () =>
  runSafeAction(
    async () => {
      await requireAutomationAiRunUser()
      return orchestratorSettingsClient.listAiModelCatalog()
    },
    { fallbackMessage: 'Could not load the AI models.', logLabel: 'listAutomationAiModelCatalogAction failed' }
  )
