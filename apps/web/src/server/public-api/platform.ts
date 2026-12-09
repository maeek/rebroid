import { z } from 'zod'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { getWebSettings, saveWebSettings } from '@/server/web-settings/store'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import { resource } from './operation'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'

const assertAdmin = (actor: { isPlatformAdmin: boolean }) => {
  if (!actor.isPlatformAdmin)
    throw new PublicActionError('Administrator access is required.', { code: 'forbidden', status: 403 })
}
const flagChange = z.strictObject({
  revision: z.int().nonnegative(),
  changes: z
    .array(z.strictObject({ key: z.string().min(1).max(64), enabled: z.boolean() }))
    .min(1)
    .max(64)
})
const featureView = z.object({
  revision: z.int().nonnegative(),
  features: z.array(
    z.object({
      key: z.string(),
      description: z.string(),
      owner: z.string(),
      revision: z.int(),
      control: z.enum(['runtime', 'deployment']),
      mutable: z.boolean(),
      enabled: z.boolean(),
      supported: z.boolean(),
      effective: z.boolean(),
      syncStatus: z.enum(['applied', 'pending', 'restart_required', 'failed']),
      disablePolicy: z.enum(['block_new', 'drain_active', 'stop_active', 'restart_required']),
      lifecycle: z.enum(['permanent', 'rollout']),
      dependencies: z.array(z.string()),
      conflicts: z.array(z.string()),
      removalCondition: z.string().nullable()
    })
  )
})

const webSettings = z.object({
  appListRefreshIntervalSeconds: z.int().min(2).max(120),
  removeDataOnDelete: z.boolean(),
  defaultViewerPreset: z.enum(['low-latency', 'balanced', 'high-quality', 'bandwidth-saver']),
  defaultViewerBitrateMbps: z.number().multipleOf(0.5).min(1).max(32),
  defaultViewerKeyboardCaptureEnabled: z.boolean(),
  defaultViewerSoundEnabled: z.boolean(),
  aiContextualSuggestionsEnabled: z.boolean(),
  auditRetentionDays: z.int().min(1).max(3650),
  passwordMinimumLength: z.int().min(passwordMinimumLengthLimits.min).max(passwordMinimumLengthLimits.max)
})
const runtimeSettings = z.object({
  defaultInactivityTimeoutSeconds: z.int().min(-1).max(86400),
  maxApkUploadSizeMb: z.int().min(1).max(512),
  removeRuntimeOnStop: z.boolean()
})
const modelRole = z.enum(['controller', 'planner', 'vision'])
const providerView = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(['openai', 'openai-compatible', 'ollama']),
  enabled: z.boolean(),
  models: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      roles: z.array(modelRole),
      defaultFor: z.array(modelRole),
      enabled: z.boolean()
    })
  )
})
const providerPatch = z.strictObject({
  label: z.string().trim().min(1).max(160).optional(),
  enabled: z.boolean().optional()
})

const businessActions = z.enum(['clean_workflow_history', 'clean_orphaned_apk_files', 'clean_runtime_logs'])
const maintenanceInput = z.strictObject({
  name: z.string().trim().min(2).max(120),
  enabled: z.boolean().optional(),
  cronExpression: z.string().trim().min(5).max(120),
  actionType: businessActions,
  payload: z
    .strictObject({ retentionDays: z.int().min(1).max(3650) })
    .nullable()
    .optional()
})
const maintenanceView = z.object({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  kind: z.enum(['predefined', 'custom']),
  predefinedKey: z.string().nullable(),
  cronExpression: z.string(),
  actionType: businessActions,
  payload: z.object({ retentionDays: z.int().optional() }).nullable(),
  lastStatus: z.enum(['never_run', 'success', 'failed']),
  lastRunAt: z.string().nullable(),
  nextRunAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

const businessTask = (task: ScheduledTask) => {
  if (!businessActions.safeParse(task.actionType).success)
    throw new PublicActionError('Maintenance schedule not found.', { code: 'not_found', status: 404 })
  return maintenanceView.parse(task)
}
const requireWrite = (actor: { ownerUserId: string; tokenId: string }) =>
  assertAdmin(reauthorizeApiToken(actor.ownerUserId, actor.tokenId, 'platform:write'))

const platform = resource('platform:read', 'platform:write')

export const platformOperations = [
  platform.get('/platform/features', 'Read platform features', { response: featureView }, async ({ actor }) => {
    assertAdmin(actor)
    return orchestratorSettingsClient.getFeatures()
  }),
  platform.patch(
    '/platform/features',
    'Change enabled platform features',
    { response: featureView, body: flagChange },
    async ({ actor }, body) => {
      assertAdmin(actor)
      const manifest = await orchestratorSettingsClient.getFeatures()
      const known = new Map<string, FeatureFlagKey>(manifest.features.map(item => [item.key, item.key]))
      const changes = body.changes.map(change => {
        const key = known.get(change.key)
        if (!key) throw new PublicActionError('Unknown platform feature.', { code: 'validation', status: 400 })
        return { key, enabled: change.enabled }
      })
      requireWrite(actor)
      return orchestratorSettingsClient.updateFeatures({ revision: body.revision, changes })
    }
  ),
  platform.get(
    '/platform/settings',
    'Read console, viewer and account defaults',
    { response: webSettings },
    async ({ actor }) => {
      assertAdmin(actor)
      return getWebSettings()
    }
  ),
  platform.patch(
    '/platform/settings',
    'Update console, viewer and account defaults',
    { body: webSettings.strict().partial(), response: webSettings },
    async ({ actor }, body) => {
      requireWrite(actor)
      return saveWebSettings(body)
    }
  ),
  platform.get(
    '/platform/settings/applications',
    'Read application runtime defaults',
    { response: runtimeSettings },
    async ({ actor }) => {
      assertAdmin(actor)
      return orchestratorSettingsClient.getSettings()
    }
  ),
  platform.patch(
    '/platform/settings/applications',
    'Update application runtime defaults',
    { body: runtimeSettings.strict().partial(), response: runtimeSettings },
    async ({ actor }, body) => {
      requireWrite(actor)
      return orchestratorSettingsClient.updateSettings(body)
    }
  ),
  platform.get(
    '/platform/ai-providers',
    'List configured AI providers and model roles',
    { response: z.array(providerView) },
    async ({ actor }) => {
      assertAdmin(actor)
      return orchestratorSettingsClient.listAiProviders()
    }
  ),
  platform.patch(
    '/platform/ai-providers/{id}',
    'Rename, enable or disable a configured AI provider',
    { body: providerPatch, response: providerView },
    async ({ actor, params }, body) => {
      requireWrite(actor)
      return orchestratorSettingsClient.updateAiProvider(params.id, body)
    }
  ),
  platform.get(
    '/platform/maintenance',
    'List business maintenance schedules',
    { response: z.array(maintenanceView) },
    async ({ actor }) => {
      assertAdmin(actor)
      return (await orchestratorScheduledTasksClient.list()).filter(
        task => businessActions.safeParse(task.actionType).success
      )
    }
  ),
  platform.get(
    '/platform/maintenance/{id}',
    'Read a business maintenance schedule',
    { response: maintenanceView },
    async ({ actor, params }) => {
      assertAdmin(actor)
      return businessTask(await orchestratorScheduledTasksClient.get(params.id))
    }
  ),
  platform.post(
    '/platform/maintenance',
    'Create a business maintenance schedule',
    { body: maintenanceInput, response: maintenanceView, status: 201 },
    async ({ actor }, body) => {
      requireWrite(actor)
      return businessTask(await orchestratorScheduledTasksClient.create(body))
    }
  ),
  platform.patch(
    '/platform/maintenance/{id}',
    'Update a business maintenance schedule',
    { body: maintenanceInput.partial(), response: maintenanceView },
    async ({ actor, params }, body) => {
      assertAdmin(actor)
      const task = businessTask(await orchestratorScheduledTasksClient.get(params.id))
      requireWrite(actor)
      return businessTask(await orchestratorScheduledTasksClient.update(params.id, body, task.actionType))
    }
  ),
  platform.post(
    '/platform/maintenance/{id}/run',
    'Run a business maintenance schedule now',
    { response: maintenanceView },
    async ({ actor, params }) => {
      assertAdmin(actor)
      const task = businessTask(await orchestratorScheduledTasksClient.get(params.id))
      requireWrite(actor)
      return businessTask(await orchestratorScheduledTasksClient.runNow(params.id, task.actionType))
    }
  ),
  platform.delete(
    '/platform/maintenance/{id}',
    'Delete a custom business maintenance schedule',
    { response: maintenanceView },
    async ({ actor, params }) => {
      assertAdmin(actor)
      const task = businessTask(await orchestratorScheduledTasksClient.get(params.id))
      requireWrite(actor)
      return businessTask(await orchestratorScheduledTasksClient.remove(params.id, task.actionType))
    }
  )
]
