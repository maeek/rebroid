import { runtimeSettingsSchema } from '@rebroid/core/contracts/settings-forms'
import { z } from 'zod'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { assertPlatformAdmin as assertAdmin, forbiddenError } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { trimmedCronExpressionSchema } from '@/server/input-schemas'
import { isAssistant } from '@/server/orchestrator/automations/assistant-rules'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { getWebSettings, saveWebSettings } from '@/server/web-settings/store'
import { webSettingsSchema } from '@/shared/contracts/ui-settings'
import { displayNameLength } from '@/shared/model/input-limits'
import { administrationOperations } from './administration'
import { alertOperations } from './alerts'
import { backupOperations } from './backups'
import { egressGatewayOperations } from './egress-gateways'
import { imageBuildOperations } from './image-builds'
import { resource, type OperationContext } from './operation'
import type { FeatureFlagKey, FeatureFlagManifest } from '@/shared/contracts/feature-flags'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'
import type { WebSettingsResponse } from '@/shared/contracts/ui-settings'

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

/** Fields that this version of the public API promises, and that are the same for every feature. */
const publicFeatures = (manifest: FeatureFlagManifest) => ({
  ...manifest,
  features: manifest.features.map(feature => ({
    ...feature,
    control: 'runtime',
    mutable: true,
    lifecycle: 'permanent',
    conflicts: [],
    removalCondition: null
  }))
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
  name: z.string().trim().min(displayNameLength.min).max(displayNameLength.max),
  enabled: z.boolean().optional(),
  cronExpression: trimmedCronExpressionSchema,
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
/** Reads the account again, because a change can take long enough for it to lose the right. */
const requireWrite = async ({ ownerUserId, tokenId }: Actor) => {
  if (tokenId !== undefined) assertAdmin(reauthorizeApiToken(ownerUserId, tokenId, 'platform:write'))
  else await requireActingAdmin('api')
}

type Actor = OperationContext['actor']

/** An assistant that an administrator turned off must not turn itself on again through the public API. */
const assertAssistantMayChangeFeatures = (
  actor: Actor,
  { features }: FeatureFlagManifest,
  changes: readonly { key: FeatureFlagKey; enabled: boolean }[]
) => {
  const assistants = features.find(({ key }) => key === 'feature.mcp')
  if (!isAssistant(actor) || !assistants || assistants.effective) return
  const needed = [assistants.key, ...assistants.dependencies]
  if (changes.some(({ key, enabled }) => enabled && needed.includes(key)))
    throw forbiddenError('AI assistants are off. An administrator turns them on in the console.')
}

/** Keeping the audit log for a shorter time deletes what it says about the assistant, and passwords are not its matter. */
const assertAssistantMayChangeSettings = async (actor: Actor, body: Partial<WebSettingsResponse>) => {
  if (!isAssistant(actor)) return
  const now = await getWebSettings()
  if ((body.auditRetentionDays ?? now.auditRetentionDays) < now.auditRetentionDays)
    throw forbiddenError('AI assistants cannot shorten how long the audit log is kept.')
  if ((body.passwordMinimumLength ?? now.passwordMinimumLength) < now.passwordMinimumLength)
    throw forbiddenError('AI assistants cannot allow shorter passwords.')
}

const platform = resource('platform:read', 'platform:write')

export const platformOperations = [
  platform.get(
    '/platform/features',
    'Read platform features',
    {
      assistant: {
        rule: 'admin.read',
        name: 'platform.getFeatures',
        short: ['revision', 'features.key', 'features.enabled', 'features.effective', 'features.syncStatus']
      },
      response: featureView
    },
    async ({ actor }) => {
      assertAdmin(actor)
      return publicFeatures(await orchestratorSettingsClient.getFeatures())
    }
  ),
  platform.patch(
    '/platform/features',
    'Change enabled platform features',
    {
      assistant: { rule: 'admin.features', name: 'platform.setFeatures', workflow: { not: 'ends-the-run' } },
      response: featureView,
      body: flagChange
    },
    async ({ actor }, body) => {
      assertAdmin(actor)
      const manifest = await orchestratorSettingsClient.getFeatures()
      const known = new Map<string, FeatureFlagKey>(manifest.features.map(item => [item.key, item.key]))
      const changes = body.changes.map(change => {
        const key = known.get(change.key)
        if (!key) throw new PublicActionError('Unknown platform feature.', { code: 'validation', status: 400 })
        return { key, enabled: change.enabled }
      })
      assertAssistantMayChangeFeatures(actor, manifest, changes)
      await requireWrite(actor)
      return publicFeatures(await orchestratorSettingsClient.updateFeatures({ revision: body.revision, changes }))
    }
  ),
  platform.get(
    '/platform/settings',
    'Read console, viewer and account defaults',
    {
      assistant: {
        rule: 'admin.read',
        name: 'platform.getSettings',
        short: [
          'appListRefreshIntervalSeconds',
          'removeDataOnDelete',
          'defaultViewerPreset',
          'defaultViewerBitrateMbps',
          'defaultViewerKeyboardCaptureEnabled',
          'defaultViewerSoundEnabled',
          'aiContextualSuggestionsEnabled',
          'auditRetentionDays',
          'passwordMinimumLength',
          'defaultLocale'
        ]
      },
      response: webSettingsSchema
    },
    async ({ actor }) => {
      assertAdmin(actor)
      return getWebSettings()
    }
  ),
  platform.patch(
    '/platform/settings',
    'Update console, viewer and account defaults',
    {
      assistant: {
        rule: 'admin.settings',
        name: 'platform.updateSettings',
        workflow: { fields: { passwordMinimumLength: 'plain' } }
      },
      body: webSettingsSchema.strict().partial(),
      response: webSettingsSchema
    },
    async ({ actor }, body) => {
      await requireWrite(actor)
      await assertAssistantMayChangeSettings(actor, body)
      return saveWebSettings(body)
    }
  ),
  platform.get(
    '/platform/settings/applications',
    'Read application runtime defaults',
    {
      assistant: {
        rule: 'admin.read',
        name: 'platform.getAndroidSettings',
        short: ['defaultInactivityTimeoutSeconds', 'maxApkUploadSizeMb', 'removeRuntimeOnStop']
      },
      response: runtimeSettingsSchema
    },
    async ({ actor }) => {
      assertAdmin(actor)
      return orchestratorSettingsClient.getSettings()
    }
  ),
  platform.patch(
    '/platform/settings/applications',
    'Update application runtime defaults',
    {
      assistant: { rule: 'admin.settings', name: 'platform.updateAndroidSettings' },
      body: runtimeSettingsSchema.strict().partial(),
      response: runtimeSettingsSchema
    },
    async ({ actor }, body) => {
      await requireWrite(actor)
      return orchestratorSettingsClient.updateSettings(body)
    }
  ),
  platform.get(
    '/platform/ai-providers',
    'List configured AI providers and model roles',
    {
      assistant: {
        rule: 'admin.read',
        name: 'platform.listAiProviders',
        short: ['id', 'label', 'kind', 'enabled', 'models.id', 'models.enabled', 'models.defaultFor']
      },
      response: z.array(providerView)
    },
    async ({ actor }) => {
      assertAdmin(actor)
      return orchestratorSettingsClient.listAiProviders()
    }
  ),
  platform.patch(
    '/platform/ai-providers/{id}',
    'Rename, enable or disable a configured AI provider',
    {
      assistant: { rule: 'admin.settings', name: 'platform.updateAiProvider' },
      body: providerPatch,
      response: providerView
    },
    async ({ actor, params }, body) => {
      await requireWrite(actor)
      return orchestratorSettingsClient.updateAiProvider(params.id, body)
    }
  ),
  platform.get(
    '/platform/maintenance',
    'List business maintenance schedules',
    {
      assistant: {
        rule: 'admin.read',
        name: 'maintenance.list',
        short: ['id', 'name', 'enabled', 'actionType', 'cronExpression', 'lastStatus', 'nextRunAt']
      },
      response: z.array(maintenanceView)
    },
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
    {
      assistant: {
        rule: 'admin.read',
        name: 'maintenance.get',
        short: ['name', 'enabled', 'actionType', 'payload', 'cronExpression', 'lastStatus', 'lastRunAt', 'nextRunAt']
      },
      response: maintenanceView
    },
    async ({ actor, params }) => {
      assertAdmin(actor)
      return businessTask(await orchestratorScheduledTasksClient.get(params.id))
    }
  ),
  platform.post(
    '/platform/maintenance',
    'Create a business maintenance schedule',
    {
      assistant: {
        rule: 'admin.maintenance',
        name: 'maintenance.create',
        workflow: {
          done: 'at-once',
          creates: { output: 'task', undo: { uses: 'rebroid.maintenance.delete', field: 'task', with: {} } }
        },
        losesData: true
      },
      body: maintenanceInput,
      response: maintenanceView,
      status: 201
    },
    async ({ actor }, body) => {
      await requireWrite(actor)
      return businessTask(await orchestratorScheduledTasksClient.create(body))
    }
  ),
  platform.patch(
    '/platform/maintenance/{id}',
    'Update a business maintenance schedule',
    {
      assistant: { rule: 'admin.maintenance', name: 'maintenance.update', losesData: true },
      body: maintenanceInput.partial(),
      response: maintenanceView
    },
    async ({ actor, params }, body) => {
      assertAdmin(actor)
      const task = businessTask(await orchestratorScheduledTasksClient.get(params.id))
      await requireWrite(actor)
      return businessTask(await orchestratorScheduledTasksClient.update(params.id, body, task.actionType))
    }
  ),
  platform.post(
    '/platform/maintenance/{id}/run',
    'Run a business maintenance schedule now',
    { assistant: { rule: 'admin.maintenance', name: 'maintenance.run', losesData: true }, response: maintenanceView },
    async ({ actor, params }) => {
      assertAdmin(actor)
      const task = businessTask(await orchestratorScheduledTasksClient.get(params.id))
      await requireWrite(actor)
      return businessTask(await orchestratorScheduledTasksClient.runNow(params.id, actor.ownerUserId, task.actionType))
    }
  ),
  platform.delete(
    '/platform/maintenance/{id}',
    'Delete a custom business maintenance schedule',
    { assistant: { rule: 'admin.maintenance', name: 'maintenance.delete' }, response: maintenanceView },
    async ({ actor, params }) => {
      assertAdmin(actor)
      const task = businessTask(await orchestratorScheduledTasksClient.get(params.id))
      await requireWrite(actor)
      return businessTask(await orchestratorScheduledTasksClient.remove(params.id, task.actionType))
    }
  ),
  ...administrationOperations,
  ...backupOperations,
  ...alertOperations,
  ...egressGatewayOperations,
  ...imageBuildOperations
]
