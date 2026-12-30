'use client'

import { useState } from 'react'
import { androidRenderingSettingsSchema } from '@rebroid/core/contracts/settings-forms'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { PlatformRuntimeFieldsSection } from '@/features/settings/orchestrator/platform-runtime-fields-section'
import { useRouterRefresh } from '@/hooks/use-router-refresh'
import { toast } from '@/hooks/use-toast'
import {
  resetOrchestratorUiSettings,
  saveOrchestratorUiSettings
} from '@/shared/model/settings/use-orchestrator-ui-settings'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { PlatformRuntimePageLayout } from './platform-runtime-page-layout'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { OrchestratorUiSettings, RuntimeUiSettingsPatch } from '@/shared/model/settings/orchestrator-ui-settings'
import type { AndroidRenderingSettings as RenderingSettings } from '@rebroid/core/android/redroid-runtime'

const runtimeFields = [
  'defaultContainerImage',
  'dockerImageRegistry',
  'defaultInactivityTimeoutSeconds',
  'maxApkUploadSizeMb',
  'removeRuntimeOnStop',
  'removeDataOnDelete',
  'androidRendering',
  'androidContainerSecurity'
] as const satisfies ReadonlyArray<keyof Omit<RuntimeUiSettingsPatch, 'services'>>

const getRuntimeSettingsPatch = (settings: OrchestratorUiSettings, savedSettings: OrchestratorUiSettings) => {
  const patch: Pick<RuntimeUiSettingsPatch, (typeof runtimeFields)[number]> = {}
  const includeChangedField = <Key extends (typeof runtimeFields)[number]>(key: Key) => {
    if (JSON.stringify(settings[key]) !== JSON.stringify(savedSettings[key])) patch[key] = settings[key]
  }
  runtimeFields.forEach(includeChangedField)
  return patch
}

export const PlatformRuntimeForm = ({
  images,
  imagesFailed = false,
  initialSettings,
  appliedRenderingSettings,
  unavailable = false
}: {
  images: PlatformImage[]
  imagesFailed?: boolean
  initialSettings: OrchestratorUiSettings
  /** Null when they could not be read, and undefined while they are being read. */
  appliedRenderingSettings?: (RenderingSettings | null)[] | null
  unavailable?: boolean
}) => {
  const t = useTranslations('settingsOrchestrator')
  const { isRefreshing: refreshing, refresh } = useRouterRefresh()
  const form = useSavedDraft({
    saved: initialSettings,
    toDraft: settings => settings,
    save: (draft, saved) => saveOrchestratorUiSettings(getRuntimeSettingsPatch(draft, saved)),
    failed: t('runtime.saveFailed'),
    countChanges: (draft, saved) => Object.keys(getRuntimeSettingsPatch(draft, saved)).length
  })
  const { draft: settings, saved: savedSettings } = form
  const [confirmSave, setConfirmSave] = useState<'rendering' | 'security' | null>(null)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const patch = getRuntimeSettingsPatch(settings, savedSettings)
  const hasChanges = form.changeCount > 0
  const renderingValid = androidRenderingSettingsSchema.safeParse(settings.androidRendering).success
  const isBusy = form.pending || unavailable
  const confirmText =
    confirmSave === 'security'
      ? {
          title: t('runtime.securityConfirm.title'),
          description: t('runtime.securityConfirm.description'),
          detailsLabel: t('runtime.securityConfirm.detailsLabel'),
          details: t('runtime.securityConfirm.details'),
          confirm: t('runtime.securityConfirm.confirm')
        }
      : {
          title: t('runtime.renderingConfirm.title'),
          description: t('runtime.renderingConfirm.description'),
          detailsLabel: t('runtime.renderingConfirm.detailsLabel'),
          details: t('runtime.renderingConfirm.details'),
          confirm: t('runtime.renderingConfirm.confirm')
        }

  const saveSettings = async () => {
    if (isBusy || !hasChanges || !renderingValid) return
    if (await form.save()) setConfirmSave(null)
  }

  const restoreSettings = async () => {
    if (isBusy) return
    const restored = await form.replace(() => resetOrchestratorUiSettings(), { failed: t('runtime.restoreFailed') })
    if (!restored) return
    setRestoreOpen(false)
    toast({ title: t('runtime.restored'), variant: 'success' })
  }

  return (
    <PlatformRuntimePageLayout>
      {unavailable ? (
        <Notice
          tone='warning'
          title={t('runtime.refreshFailedTitle')}
          description={t('runtime.refreshFailedDescription')}
          retry={{ pending: refreshing, onRetry: refresh }}
        />
      ) : null}
      <PlatformRuntimeFieldsSection
        images={images}
        imagesFailed={imagesFailed}
        settings={settings}
        savedSettings={savedSettings}
        savedRenderingSettings={savedSettings.androidRendering}
        appliedRenderingSettings={appliedRenderingSettings}
        disabled={isBusy}
        onRestore={() => setRestoreOpen(true)}
        onSettingsChange={form.change}
        onSubmit={event => {
          event.preventDefault()
          if (isBusy || !hasChanges || !renderingValid) return
          if (patch.androidContainerSecurity) {
            setConfirmSave('security')
          } else if (patch.androidRendering) {
            setConfirmSave('rendering')
          } else {
            void saveSettings()
          }
        }}
      />
      <UnsavedChanges
        {...form.bar}
        disabled={isBusy}
        saveDisabled={!renderingValid}
        form='runtime-defaults-form'
      />
      <ConfirmMutationDialog
        open={confirmSave !== null}
        onOpenChange={open => {
          if (!open) setConfirmSave(null)
        }}
        title={confirmText.title}
        description={confirmText.description}
        details={{ label: confirmText.detailsLabel, content: confirmText.details }}
        confirmLabel={confirmText.confirm}
        confirmDisabled={isBusy || !hasChanges || !renderingValid}
        tone='warning'
        pending={form.bar.saving}
        pendingLabel={t('saving')}
        onConfirm={() => void saveSettings()}
      />
      <ConfirmMutationDialog
        open={restoreOpen}
        onOpenChange={setRestoreOpen}
        title={t('runtime.restoreConfirm.title')}
        description={t('runtime.restoreConfirm.description')}
        confirmLabel={t('runtime.restoreConfirm.confirm')}
        confirmDisabled={unavailable}
        tone='warning'
        pending={form.pending && !form.bar.saving}
        pendingLabel={t('runtime.restoreConfirm.pending')}
        onConfirm={() => void restoreSettings()}
      />
    </PlatformRuntimePageLayout>
  )
}
