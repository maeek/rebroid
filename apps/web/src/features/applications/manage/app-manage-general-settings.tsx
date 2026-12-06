import { useRef, useState, type Ref } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { uploadApkWithFeedback } from '@/features/applications/apks/upload-apk-with-feedback'
import { AppIdentitySection } from '@/features/applications/components/app-identity-section'
import { toast } from '@/hooks/use-toast'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { updateApkAction } from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { DetailFields } from '@/shared/ui/detail-fields'
import { AppManageIconPanel, type AppManageIconPanelProps } from './app-manage-icon-panel'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { UploadedApk } from '@/shared/contracts/application'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

type AppManageGeneralSettingsProps = {
  app?: AppDefinition
  appId: string
  canReplaceApk?: boolean
  canUploadApk?: boolean
  name: string
  nameModified?: boolean
  initialSettings: OrchestratorUiSettings
  iconEditor: Omit<AppManageIconPanelProps, 'appName' | 'maxUploadSizeMb'>
  nameError?: string
  nameInputRef?: Ref<HTMLInputElement>
  onAppNameChange: (value: string) => void
}

export const AppManageGeneralSettings = ({
  app,
  appId,
  canReplaceApk = false,
  canUploadApk = false,
  name,
  nameModified,
  initialSettings,
  iconEditor,
  nameError,
  nameInputRef,
  onAppNameChange
}: AppManageGeneralSettingsProps) => {
  const [pendingApkName, setPendingApkName] = useState<string | null>(null)
  const [apkUploadProgress, setApkUploadProgress] = useState<number | null>(null)
  const [apkError, setApkError] = useState<string>()
  const settings = useOrchestratorUiSettings(initialSettings)
  const router = useRouter()
  const [selected, setSelected] = useState<UploadedApk | null>(null)
  const [applying, setApplying] = useState(false)
  const applyingLock = useRef(false)
  const timing =
    app?.status === 'running'
      ? 'Installation starts immediately on this running device.'
      : 'The device will install this APK on its next start.'
  const choose = (apk: UploadedApk) => {
    setApkError(undefined)
    setSelected(apk)
  }
  const apply = async () => {
    if (!selected || !canReplaceApk || applyingLock.current) return
    applyingLock.current = true
    setApplying(true)
    setApkError(undefined)
    try {
      unwrapActionResult(await updateApkAction(appId, selected.id))
      toast({ title: 'APK changed', variant: 'success' })
      setSelected(null)
      router.refresh()
    } catch (cause) {
      setApkError(getDisplayErrorMessage(cause, 'Could not change the APK.'))
    } finally {
      applyingLock.current = false
      setApplying(false)
    }
  }

  const handleApkUpload = async (file: File | null) => {
    if (!file || pendingApkName !== null || !canReplaceApk || !canUploadApk) return

    setPendingApkName(file.name)
    setApkError(undefined)

    try {
      const uploaded = await uploadApkWithFeedback({
        errorTitle: 'Could not upload APK',
        file,
        maxApkUploadSizeMb: settings.maxApkUploadSizeMb,
        onProgress: setApkUploadProgress,
        onError: setApkError
      })
      if (!uploaded) return

      choose(uploaded)
    } catch (cause) {
      setApkError(getDisplayErrorMessage(cause, 'Could not replace the APK.'))
    } finally {
      setPendingApkName(null)
      setApkUploadProgress(null)
    }
  }

  return (
    <>
      <AppIdentitySection
        valuesName={name}
        nameModified={nameModified}
        nameError={nameError}
        nameInputRef={nameInputRef}
        pickerLabel='Change APK'
        apkDescription={timing}
        apkError={selected ? undefined : apkError}
        onNameChange={onAppNameChange}
        uploadedApkLabel={app?.apkOriginalName}
        isUploadingApk={pendingApkName !== null}
        pendingApkName={pendingApkName}
        apkUploadProgress={apkUploadProgress}
        onSavedApkSelect={canReplaceApk ? choose : undefined}
        uploadDisabled={!canReplaceApk || !canUploadApk}
        onApkSelect={file => {
          void handleApkUpload(file)
        }}
        iconSlot={
          <AppManageIconPanel
            {...iconEditor}
            appName={name}
            maxUploadSizeMb={settings.maxApkUploadSizeMb}
          />
        }
      />
      <ConfirmMutationDialog
        open={Boolean(selected)}
        title={`Change APK on ${app?.name ?? name}?`}
        description={timing}
        tone='warning'
        confirmLabel='Change APK'
        pendingLabel='Applying…'
        pending={applying}
        error={selected ? apkError : undefined}
        onConfirm={() => void apply()}
        onOpenChange={open => {
          if (!open) {
            setSelected(null)
            setApkError(undefined)
          }
        }}
      >
        {selected && (
          <DetailFields
            fields={[
              {
                label: 'Current APK',
                value: [app?.apkOriginalName, app?.apkPackageName].filter(Boolean).join(' · ') || 'No APK configured',
                fullWidth: true
              },
              {
                label: 'Selected APK',
                value: [selected.originalName, selected.packageName].filter(Boolean).join(' · '),
                fullWidth: true
              },
              { label: 'Selected SHA-256', value: selected.sha256, code: true, fullWidth: true }
            ]}
          />
        )}
      </ConfirmMutationDialog>
    </>
  )
}
