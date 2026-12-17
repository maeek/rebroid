import 'server-only'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getOrchestratorBaseUrl } from '@/server/orchestrator/config'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { getWebSettings, saveWebSettings } from '@/server/web-settings/store'
import {
  defaultRuntimeSettingsResponse,
  defaultWebSettingsResponse,
  normalizeOrchestratorUiSettings,
  pickGeneralUiSettings
} from '@/shared/model/settings/orchestrator-ui-settings'
import type { OrchestratorSettingsResponse, WebSettingsResponse } from '@/shared/contracts/ui-settings'
import type {
  AiUiSettings,
  GeneralUiSettings,
  RuntimeUiSettingsPatch
} from '@/shared/model/settings/orchestrator-ui-settings'

const readOptionalRuntimeSettings = () =>
  orchestratorSettingsClient.getSettings().catch(() => defaultRuntimeSettingsResponse)

const combineSettings = (web: WebSettingsResponse, orchestrator: OrchestratorSettingsResponse) =>
  normalizeOrchestratorUiSettings(web, orchestrator, getOrchestratorBaseUrl())

const recordUpdate = (
  admin: Awaited<ReturnType<typeof requireAdmin>>,
  scope: string,
  failureDetails?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'settings',
    action: `settings.${scope}.update`,
    resourceType: 'ui_settings',
    ...(failureDetails ? { outcome: 'failure', details: failureDetails } : {})
  })

const saveWebPreferences = async (
  settings: GeneralUiSettings | AiUiSettings,
  scope: 'general' | 'general_reset' | 'ai'
) => {
  const admin = await requireAdmin('api')
  const web = await saveWebSettings(settings)
  recordUpdate(admin, scope)
  return combineSettings(web, await readOptionalRuntimeSettings())
}

export const saveGeneralUiSettings = (settings: GeneralUiSettings) => saveWebPreferences(settings, 'general')

export const resetGeneralUiSettings = () =>
  saveWebPreferences(pickGeneralUiSettings(defaultWebSettingsResponse), 'general_reset')

export const saveAiUiSettings = (settings: AiUiSettings) => saveWebPreferences(settings, 'ai')

export const saveRuntimeUiSettings = async (settings: RuntimeUiSettingsPatch) => {
  const admin = await requireAdmin('api')
  const { removeDataOnDelete, ...runtimeSettings } = settings
  const changesRuntime = Object.keys(runtimeSettings).length > 0
  let web = await getWebSettings()
  const orchestrator = changesRuntime
    ? await orchestratorSettingsClient.updateSettings(runtimeSettings)
    : await orchestratorSettingsClient.getSettings()
  if (runtimeSettings.androidRendering) {
    recordAuditEvent({
      actorUserId: admin.id,
      actorLabel: auditActorLabel(admin),
      category: 'settings',
      action: 'settings.android_rendering.update',
      resourceType: 'android_rendering',
      details: orchestrator.androidRendering
    })
  }
  if (runtimeSettings.androidContainerSecurity) {
    recordAuditEvent({
      actorUserId: admin.id,
      actorLabel: auditActorLabel(admin),
      category: 'settings',
      action: 'settings.android_container_security.update',
      resourceType: 'android_container_security',
      details: orchestrator.androidContainerSecurity
    })
  }
  if (removeDataOnDelete !== undefined) {
    try {
      web = await saveWebSettings({ removeDataOnDelete })
    } catch (error) {
      if (!changesRuntime) throw error
      recordUpdate(admin, 'runtime', { runtimeSettingsSaved: true, deletionPolicySaved: false })
      throw new PublicActionError(
        'Runtime settings were saved. The app data deletion policy could not be saved. Try saving again.',
        { code: 'internal', status: 500 }
      )
    }
  }
  recordUpdate(admin, 'runtime')
  return combineSettings(web, orchestrator)
}

export const resetRuntimeUiSettings = async () => {
  const admin = await requireAdmin('api')
  const web = await getWebSettings()
  const orchestrator = await orchestratorSettingsClient.resetSettings()
  recordUpdate(admin, 'runtime_reset')
  return combineSettings(web, orchestrator)
}
