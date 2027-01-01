'use server'

import { aiProviderHealthQuerySchema, downloadAiProviderModelSchema } from '@rebroid/core/contracts/ai-providers'
import { featureFlagChangesSchema, updateFeatureFlagsSchema } from '@rebroid/core/contracts/feature-flags'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { serverAction } from '@/server/actions/server-action'
import { actionId } from '@/server/actions/validated-action'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { assertPermission, forbiddenError } from '@/server/auth/permission-errors'
import { findSetupAdministrator } from '@/server/backups/setup-administrator'
import { getCurrentUserContext } from '../current-user'
import { revalidateOrchestratorSettingsPage } from '../shared'
import { aiProviderInput, aiProviderModelInput, featureKeyInput, providerTarget, usageSetupInput } from './action-input'
import { orchestratorSettingsClient as client } from './client'

const requireAutomationAiRunUser = async () => {
  const user = await getCurrentUserContext()
  assertPermission(user.permissions, 'automations:run-ai', 'You do not have permission to use automation AI.')
  return user
}

/** Audits a change of the settings, and has the pages that show them read again. */
const settingsChanged = (
  admin: AuditActor,
  change: {
    action: `settings.${string}`
    resourceType: 'feature_flags' | 'ai_provider'
    resourceId?: string
    details?: Record<string, unknown>
  }
) => {
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    ...change
  })
  revalidateOrchestratorSettingsPage()
}

export const getOrchestratorSettingsAction = async () => {
  await requireActingAdmin()
  return client.getSettings()
}

/** Returns a result so a refusal keeps its message and the devices that cause it in production builds. */
export const updateFeatureFlagsAction = serverAction({
  access: () => requireActingAdmin(),
  input: updateFeatureFlagsSchema,
  failure: 'Could not update the feature.',
  run: async (input, admin) => {
    const before = await client.getFeatures()
    const result = await client.updateFeatures(input)
    const previous = new Map(before.features.map(feature => [feature.key, feature.enabled]))
    const changes = result.features
      .filter(feature => previous.get(feature.key) !== feature.enabled)
      .map(feature => ({ key: feature.key, from: previous.get(feature.key), to: feature.enabled }))
    settingsChanged(admin, {
      action: 'settings.features.update',
      resourceType: 'feature_flags',
      details: { changes }
    })
    return result
  }
})

/** Checks again what each feature needs, for example that the Docker socket is mounted and the engine answers. */
export const refreshFeatureSupportAction = async () =>
  runSafeAction(
    async () => {
      await requireActingAdmin()
      const result = await client.refreshFeatureSupport()
      revalidateOrchestratorSettingsPage()
      return result
    },
    { fallbackMessage: 'Could not check the features again.', logLabel: 'refreshFeatureSupportAction failed' }
  )

/** What turning features off would stop, for the confirmation before the change. */
export const previewFeatureImpactAction = serverAction({
  access: () => requireActingAdmin(),
  input: featureFlagChangesSchema,
  failure: 'Could not check what the change stops.',
  run: changes => client.previewFeatureImpact(changes)
})

export const retryFeatureSynchronizationAction = serverAction({
  access: () => requireActingAdmin(),
  input: featureKeyInput,
  failure: 'Could not retry the change.',
  run: async (feature, admin) => {
    const result = await client.retryFeatureSynchronization(feature)
    settingsChanged(admin, {
      action: 'settings.features.retry',
      resourceType: 'feature_flags',
      resourceId: feature
    })
    return result
  }
})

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
      await client.refreshFeatureSupport()
      return client.getUsageSetup()
    },
    { fallbackMessage: 'Could not check the services again.', logLabel: 'refreshUsageSetupSupportAction failed' }
  )

export const applyUsageSetupAction = serverAction({
  access: requireSetupAdministrator,
  input: usageSetupInput,
  failure: 'Could not save the usage.',
  run: async (input, admin) => {
    const result = await client.applyUsageSetup({ ...input, completedBy: auditActorLabel(admin) })
    settingsChanged(admin, {
      action: 'settings.usage-setup.apply',
      resourceType: 'feature_flags',
      details: { selection: input.selection }
    })
    return result
  }
})

export const listAutomationAiProvidersAction = async () => {
  await requireActingAdmin()
  return client.listAiProviders()
}

export const createAutomationAiProviderAction = serverAction({
  access: () => requireActingAdmin(),
  input: aiProviderInput,
  failure: 'Could not add the AI provider.',
  run: async (input, admin) => {
    const result = await client.createAiProvider(input)
    settingsChanged(admin, {
      action: 'settings.ai_provider.create',
      resourceType: 'ai_provider',
      resourceId: result.id
    })
    return result
  }
})

export const checkAutomationAiProviderCandidateHealthAction = serverAction({
  access: () => requireActingAdmin(),
  input: aiProviderInput,
  failure: 'Could not check the AI provider.',
  run: input => client.checkAiProviderCandidateHealth(input)
})

export const updateAutomationAiProviderAction = serverAction({
  access: () => requireActingAdmin(),
  input: providerTarget.extend({ input: aiProviderInput.partial() }),
  failure: 'Could not update the AI provider.',
  run: async ({ providerId, input }, admin) => {
    const result = await client.updateAiProvider(providerId, input)
    settingsChanged(admin, {
      action: 'settings.ai_provider.update',
      resourceType: 'ai_provider',
      resourceId: result.id
    })
    return result
  }
})

const deleteAutomationAiProvider = serverAction({
  access: () => requireActingAdmin(),
  input: actionId,
  failure: 'Could not delete the AI provider.',
  run: async (providerId, admin) => {
    await client.deleteAiProvider(providerId)
    settingsChanged(admin, {
      action: 'settings.ai_provider.delete',
      resourceType: 'ai_provider',
      resourceId: providerId
    })
  }
})

// All providers are stored in one settings record.
const oneProviderAtATime = { concurrency: 1 }

export const setAutomationAiProvidersEnabledAction = async (providerIds: string[], enabled: boolean) =>
  runBulk(
    providerIds,
    providerId => updateAutomationAiProviderAction({ providerId, input: { enabled } }),
    oneProviderAtATime
  )

export const deleteAutomationAiProvidersAction = async (providerIds: string[]) =>
  runBulk(providerIds, deleteAutomationAiProvider, oneProviderAtATime)

export const checkAutomationAiProviderHealthAction = serverAction({
  access: requireAutomationAiRunUser,
  input: providerTarget.extend(aiProviderHealthQuerySchema.shape),
  failure: 'Could not check the AI provider.',
  run: ({ providerId, modelId, role }) => client.checkAiProviderHealth(providerId, modelId, role)
})

/** Returns a result: a thrown error loses its message in production builds and shows as a React error code. */
export const listAutomationAiProviderRemoteModelsAction = serverAction({
  access: () => requireActingAdmin(),
  input: actionId,
  failure: 'Could not load the models of the AI provider.',
  run: providerId => client.listAiProviderRemoteModels(providerId)
})

export const createAutomationAiProviderModelAction = serverAction({
  access: () => requireActingAdmin(),
  input: providerTarget.extend({ model: aiProviderModelInput }),
  failure: 'Could not add the model.',
  run: async ({ providerId, model }, admin) => {
    const result = await client.createAiProviderModel(providerId, model)
    settingsChanged(admin, {
      action: 'settings.ai_provider_model.create',
      resourceType: 'ai_provider',
      resourceId: providerId,
      details: { modelId: result.id }
    })
    return result
  }
})

export const downloadAutomationAiProviderModelAction = serverAction({
  access: () => requireActingAdmin(),
  input: providerTarget.extend(downloadAiProviderModelSchema.shape),
  failure: 'Could not download the model.',
  run: async ({ providerId, ...model }, admin) => {
    const result = await client.downloadAiProviderModel(providerId, model)
    settingsChanged(admin, {
      action: 'settings.ai_provider_model.download',
      resourceType: 'ai_provider',
      resourceId: providerId,
      details: { modelId: model.modelId }
    })
    return result
  }
})

export const getAutomationAiProviderModelDownloadAction = serverAction({
  access: () => requireActingAdmin(),
  input: providerTarget.extend({ downloadId: actionId }),
  failure: 'Could not read the progress of the download.',
  run: ({ providerId, downloadId }) => client.getAiProviderModelDownload(providerId, downloadId)
})

export const listAutomationAiModelCatalogAction = async () =>
  runSafeAction(
    async () => {
      await requireAutomationAiRunUser()
      return client.listAiModelCatalog()
    },
    { fallbackMessage: 'Could not load the AI models.', logLabel: 'listAutomationAiModelCatalogAction failed' }
  )
