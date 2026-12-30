import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { setAppIconAction } from '@/server/app-icons/actions/set-app-icon-action'
import {
  updateApkAction,
  updateApplicationAction
} from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { appRuntimeFields, type AppRuntimeFieldErrors } from '../model/app-runtime-settings'
import { appManageDraftFromApp, buildAppManageUpdateInput, mergeAppConfiguration } from './use-app-manage-draft'
import type { useAppIconEdit } from './use-app-icon-edit'
import type { useAppManageApk } from './use-app-manage-apk'
import type { AppConfigurationSettings, useAppManageDraft } from './use-app-manage-draft'
import type { useApplicationViewerApp } from '@/features/applications/detail/application-viewer-context'

/** The errors that the server gave for fields of this page. Null when it named none of them. */
const refusedFields = (errors: Record<string, string[] | undefined>) => {
  const runtime: AppRuntimeFieldErrors = {}
  for (const field of appRuntimeFields) {
    if (errors[field]?.length) runtime[field] = errors[field].join(' ')
  }
  const name = errors.name?.length ? errors.name.join(' ') : undefined
  return name !== undefined || Object.keys(runtime).length > 0 ? { name, runtime } : null
}

/**
 * Saves the configuration of a device: its settings, then its icon, then its APK. The first part that fails stops the
 * save. What was saved before it stays, and its message says so.
 */
export const useAppManageSave = ({
  app,
  setApp,
  configuration,
  icon,
  apk,
  onSettingsSaved
}: Pick<ReturnType<typeof useApplicationViewerApp>, 'app' | 'setApp'> & {
  configuration: ReturnType<typeof useAppManageDraft>
  icon: ReturnType<typeof useAppIconEdit>
  apk: ReturnType<typeof useAppManageApk>
  onSettingsSaved: () => void
}) => {
  const t = useTranslations('applications.manage.form')
  const failureText = useFailureText()
  const router = useRouter()
  const { run, pending } = useAction()
  const { draft, modified, isSettingsDirty, isIconDirty, resetSettings, resetIcon } = configuration
  const feedback = useSaveFeedback(JSON.stringify(draft))
  const [nameError, setNameError] = useState<string>()
  const [runtimeErrors, setRuntimeErrors] = useState<AppRuntimeFieldErrors>({})

  const clearErrors = () => {
    setNameError(undefined)
    setRuntimeErrors({})
    icon.setError(undefined)
  }

  /** Why a later part failed, with a note when an earlier one is already saved. */
  const partFailure = (error: unknown, fallback: string, savedBefore: boolean) => {
    const message = failureText.message(error, fallback)
    return savedBefore ? t('otherSettingsSaved', { message }) : message
  }

  /** Returns the saved device, or null when a field was refused. */
  const saveSettings = async () => {
    const result = await updateApplicationAction(app.id, buildAppManageUpdateInput(draft, modified))
    const refused = !result.ok && result.error.fieldErrors ? refusedFields(result.error.fieldErrors) : null
    if (refused) {
      setNameError(refused.name)
      setRuntimeErrors(refused.runtime)
      return null
    }
    const next = mapAndroidApplicationToAppDefinition(unwrapActionResult(result))
    setApp(current => mergeAppConfiguration(next, current ?? app))
    resetSettings()
    onSettingsSaved()
    if (next.name !== app.name) notifyRecentAppsUpdated()
    return mergeAppConfiguration(next, app)
  }

  const saveIcon = async () => {
    try {
      const saved = unwrapActionResult(await setAppIconAction(app.id, draft.icon))
      setApp(current => (current ? { ...current, icon: saved } : current))
      resetIcon()
      notifyRecentAppsUpdated()
      return { icon: saved }
    } catch (error) {
      icon.setError(partFailure(error, t('iconSaveFailed'), isSettingsDirty))
      return null
    }
  }

  const saveApk = async (apkId: string) => {
    try {
      unwrapActionResult(await updateApkAction(app.id, apkId))
      apk.clear()
      return true
    } catch (error) {
      apk.setError(partFailure(error, t('apkChangeFailed'), isSettingsDirty || isIconDirty))
      return false
    }
  }

  const save = () =>
    run(
      async () => {
        feedback.resetSaveFeedback()
        clearErrors()
        let saved = app
        if (isSettingsDirty) {
          const next = await saveSettings()
          if (!next) return
          saved = next
        }
        if (isIconDirty) {
          const next = await saveIcon()
          if (!next) return
          saved = { ...saved, ...next }
        }
        if (apk.selected && !(await saveApk(apk.selected.id))) return
        feedback.confirmSaved(JSON.stringify(appManageDraftFromApp(saved)))
        router.refresh()
      },
      { failed: t('saveFailed') }
    )

  return {
    save,
    saving: pending,
    saved: feedback.saved,
    nameError,
    clearNameError: () => setNameError(undefined),
    runtimeErrors,
    /** Drops the errors of the settings that a change sets. */
    clearRuntimeErrors: (patch: Partial<AppConfigurationSettings>) =>
      setRuntimeErrors(current =>
        Object.fromEntries(
          Object.entries(current).filter(([field]) => patch[field as keyof typeof patch] === undefined)
        )
      ),
    clearErrors
  }
}
