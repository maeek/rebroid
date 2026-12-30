'use client'

import { useEffect, useRef, useState } from 'react'
import { isRedroidRuntime } from '@rebroid/core/android/redroid-runtime'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { EditorFormContext } from '@/components/ui/editor-form-context'
import { Visible } from '@/components/ui/visible'
import { AppLifecycleFields } from '@/features/applications/components/app-lifecycle-fields'
import { DeviceApkRow } from '@/features/applications/components/device-form/device-apk-row'
import { DeviceNameRow } from '@/features/applications/components/device-form/device-name-row'
import {
  customDisplayFields,
  displayValuesFromArgs,
  getDisplayConfig,
  parseCustomDisplayValue,
  withDisplayArgs,
  type DeviceDisplayValues
} from '@/features/applications/components/device-form/display-values'
import { AppResourceNavigation } from '@/features/applications/detail/app-resource-navigation'
import { AppViewerStatusSection } from '@/features/applications/detail/app-viewer-status-section'
import { useApplicationViewerApp } from '@/features/applications/detail/application-viewer-context'
import { useAppRuntimeValidation } from '@/features/applications/hooks/use-app-runtime-validation'
import { AppViewerActions } from '@/features/applications/viewer/actions/app-viewer-actions'
import { AppViewerHeading } from '@/features/applications/viewer/components/heading'
import { listSelectableRuntimeImagesAction } from '@/server/orchestrator/platform/image-actions'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import {
  findPlatformImageByReference,
  runtimeKindForImageReference
} from '@/shared/model/runtime-image/runtime-image-metadata'
import { useOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { useResourceLimitBounds } from '@/shared/model/settings/use-resource-limit-bounds'
import { resolveDeviceSettingsAccess } from '@/shared/permissions/device-config'
import { hasPermission } from '@/shared/permissions/permissions'
import { AppResourceHeader } from '@/shared/ui/device-page/app-resource-layout'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { PageContent } from '@/shared/ui/page/page-layout'
import { SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { AppManageEnvironmentSection } from './app-manage-environment-section'
import { useAppIconEdit } from './use-app-icon-edit'
import { useAppManageApk } from './use-app-manage-apk'
import { useAppManageDraft, type AppConfigurationSettings } from './use-app-manage-draft'
import { useAppManageSave } from './use-app-manage-save'
import type { PlatformImage } from '@/shared/contracts/platform'

const sameDisplay = (left: DeviceDisplayValues, right: DeviceDisplayValues) => {
  const a = getDisplayConfig(left)
  const b = getDisplayConfig(right)
  return a !== null && b !== null && a.width === b.width && a.height === b.height && a.dpi === b.dpi
}

const customDisplayErrors = (values: DeviceDisplayValues, message: string) => {
  if (values.redroidDisplayProfileId !== 'custom') return {}
  const errors: Record<string, string[]> = {}
  for (const [, field] of customDisplayFields) {
    if (parseCustomDisplayValue(values[field]) === null) errors[field] = [message]
  }
  return errors
}

type AppManageProps = {
  /** Lists the images an administrator may choose. Previews pass a fixed list instead of calling the server. */
  loadRuntimeImages?: () => Promise<PlatformImage[]>
}

export const AppManage = ({ loadRuntimeImages = listSelectableRuntimeImagesAction }: AppManageProps = {}) => {
  const t = useTranslations('applications.manage.form')
  const tDetail = useTranslations('applications.detail')
  const {
    app: currentApp,
    setApp,
    permissions,
    initialSettings,
    isForeignOwnedApp,
    canViewAuditActivity
  } = useApplicationViewerApp()
  const [displayEdit, setDisplayEdit] = useState<DeviceDisplayValues | null>(null)
  const [images, setImages] = useState<PlatformImage[]>([])
  const nameInput = useRef<HTMLInputElement>(null)
  const configurationFields = useRef<HTMLFieldSetElement>(null)
  const settings = useOrchestratorUiSettings(initialSettings)
  const { canChangeSessionLimit, canChangeResources, canChangeContainerArgs, canChangeBaseImage } =
    resolveDeviceSettingsAccess(permissions)
  const canViewBackendDetails = hasPermission(permissions, 'applications:view-backend-details')
  const canViewLogs = hasPermission(permissions, 'applications:view-logs')
  const configuration = useAppManageDraft(currentApp, {
    canChangeBaseImage,
    canChangeSessionLimit,
    canChangeResources,
    canChangeContainerArgs
  })
  const { displayApp, draft, modified, isIconDirty, updateForm, updateIcon } = configuration
  const icon = useAppIconEdit({ maxSizeMb: settings.maxApkUploadSizeMb, onIcon: updateIcon })
  const apk = useAppManageApk({
    maxApkUploadSizeMb: settings.maxApkUploadSizeMb,
    canReplace: !isForeignOwnedApp && hasPermission(permissions, 'applications:update-apk'),
    canUpload: hasPermission(permissions, 'applications:upload-apk')
  })
  const saving = useAppManageSave({
    app: currentApp,
    setApp,
    configuration,
    icon,
    apk,
    onSettingsSaved: () => setDisplayEdit(null)
  })
  const { nameError } = saving
  const resourceLimits = useResourceLimitBounds(canChangeResources)
  const runtimeValidation = useAppRuntimeValidation(
    configurationFields,
    draft,
    {
      inactivityTimeoutSeconds: canChangeSessionLimit,
      memoryLimitMb: canChangeResources,
      cpuLimitCpus: canChangeResources
    },
    resourceLimits,
    modified
  )
  const isRuntimeInvalid = Object.keys(runtimeValidation.errors).length > 0
  const isRedroid = isRedroidRuntime(
    draft.containerImage,
    runtimeKindForImageReference(images, draft.containerImage, currentApp.runtimeKind ?? 'generic')
  )
  const savedDisplay = displayValuesFromArgs(currentApp.containerArgs)
  const display = displayEdit ?? displayValuesFromArgs(draft.customContainerArgs)
  const displayErrors = displayEdit ? customDisplayErrors(displayEdit, t('displayNumberError')) : {}
  const isDisplayInvalid = Object.keys(displayErrors).length > 0
  const displayModified = isDisplayInvalid || !sameDisplay(display, savedDisplay)
  const isDirty = configuration.isDirty || apk.selected !== null
  const hasUnsavedChanges = isDirty || isRuntimeInvalid || icon.preparing || apk.uploading
  // Starting uses the saved configuration, so unsaved edits would silently not apply.
  const startBlockedReason = hasUnsavedChanges ? t('startBlocked') : undefined
  const changeCount = Object.values(modified).filter(Boolean).length + (isIconDirty ? 1 : 0) + (apk.selected ? 1 : 0)
  const isRunning = currentApp.status === 'running'
  const restartsRuntime =
    modified.containerImage || modified.customContainerArgs || modified.memoryLimitMb || modified.cpuLimitCpus
  let saveNote: string | undefined
  if (apk.selected) saveNote = isRunning ? t('noteApkNow') : t('noteApkNextStart')
  else if (restartsRuntime) saveNote = isRunning ? t('noteAfterRestart') : t('noteNextStart')

  useEffect(() => {
    if (!canChangeBaseImage) return
    let current = true
    loadRuntimeImages()
      .then(result => {
        if (current) setImages(result)
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [canChangeBaseImage, loadRuntimeImages])

  useEffect(() => {
    if (nameError) nameInput.current?.focus()
  }, [nameError])

  const updateRuntime = (patch: Partial<AppConfigurationSettings>) => {
    saving.clearRuntimeErrors(patch)
    updateForm(patch)
  }

  const changeDisplay = (patch: Partial<DeviceDisplayValues>) => {
    const next = { ...display, ...patch }
    setDisplayEdit(next)
    const config = getDisplayConfig(next)
    if (config) updateForm({ customContainerArgs: withDisplayArgs(draft.customContainerArgs, config) })
  }

  let iconAction: { label: string; run: () => void } | undefined
  if (isIconDirty) iconAction = { label: t('undoIcon'), run: configuration.resetIcon }
  else if (draft.icon) iconAction = { label: t('removeIcon'), run: () => updateIcon(null) }

  const discard = () => {
    configuration.discardChanges()
    apk.clear()
    setDisplayEdit(null)
    saving.clearErrors()
  }

  const handleSave = async () => {
    if (!isDirty || saving.saving || icon.preparing || isDisplayInvalid) return
    if (Object.keys(runtimeValidation.validate()).length > 0) return
    await saving.save()
  }

  return (
    <EditorPage>
      <PageContent>
        <div>
          <div className='flex flex-col gap-6'>
            <AppResourceHeader
              heading={
                <AppViewerHeading
                  app={displayApp}
                  showStatusBadge
                >
                  <AppViewerActions startBlockedReason={startBlockedReason} />
                </AppViewerHeading>
              }
              navigation={
                <AppResourceNavigation
                  appId={currentApp.id}
                  active='configuration'
                  canViewAuditActivity={canViewAuditActivity}
                  permissions={permissions}
                  isForeignOwnedApp={isForeignOwnedApp}
                />
              }
            />
            <Visible when={isForeignOwnedApp}>
              <Badge
                variant='outline'
                className='w-fit'
              >
                {tDetail('owner.label', {
                  owner: currentApp.ownerDisplayName ?? currentApp.ownerUserId ?? tDetail('owner.unknown')
                })}
              </Badge>
            </Visible>
          </div>
          <AppViewerStatusSection
            app={currentApp}
            canDiagnose={canViewBackendDetails || (canViewLogs && !isForeignOwnedApp)}
            startBlocked={hasUnsavedChanges}
          />
        </div>
        <EditorFormContext.Provider value={false}>
          <fieldset
            ref={configurationFields}
            className='w-full min-w-0 pb-16'
            disabled={saving.saving}
            onInput={runtimeValidation.onInput}
          >
            <SettingsSections>
              <SettingsSection title={t('sectionDevice')}>
                <DeviceNameRow
                  name={draft.name}
                  modified={modified.name || isIconDirty}
                  error={nameError}
                  disabled={saving.saving}
                  inputRef={nameInput}
                  onNameChange={value => {
                    saving.clearNameError()
                    updateForm({ name: value })
                  }}
                  icon={{
                    iconPreview: draft.icon,
                    autoExtractIcon: false,
                    pending: icon.preparing,
                    disabled: isForeignOwnedApp,
                    error: icon.error,
                    onIconChange: event => void icon.pick(event),
                    action: iconAction
                  }}
                />
              </SettingsSection>

              <SettingsSection title={t('sectionApp')}>
                <DeviceApkRow
                  uploadedApk={apk.selected}
                  currentFile={
                    currentApp.apkOriginalName
                      ? { name: currentApp.apkOriginalName, detail: currentApp.apkPackageName ?? undefined }
                      : null
                  }
                  label={t('apkLabel')}
                  description={isRunning ? t('apkRunning') : t('apkNextStart')}
                  clearLabel={t('undo')}
                  modified={apk.selected !== null}
                  pendingApkName={apk.pendingName}
                  isUploadingApk={apk.uploading}
                  apkUploadProgress={apk.progress}
                  apkUploadTransfer={apk.transfer}
                  onApkSelect={file => void apk.upload(file)}
                  onSavedApkSelect={apk.choose}
                  onClearApk={apk.selected ? apk.clear : undefined}
                  uploadDisabled={isForeignOwnedApp || !hasPermission(permissions, 'applications:upload-apk')}
                  disabled={
                    saving.saving || isForeignOwnedApp || !hasPermission(permissions, 'applications:update-apk')
                  }
                  error={apk.error}
                />
              </SettingsSection>

              <AppManageEnvironmentSection
                app={currentApp}
                images={images}
                containerImage={draft.containerImage}
                containerImageModified={modified.containerImage}
                containerArgs={draft.customContainerArgs}
                containerArgsModified={modified.customContainerArgs}
                isRedroid={isRedroid}
                display={display}
                displayModified={displayModified}
                displayErrors={displayErrors}
                canChangeBaseImage={canChangeBaseImage}
                canChangeContainerArgs={canChangeContainerArgs}
                canViewBackendDetails={canViewBackendDetails}
                networkHref={appResourceHref(currentApp.id, 'network')}
                disabled={saving.saving}
                onContainerImageChange={value => {
                  const saved = findPlatformImageByReference(images, currentApp.containerImage)
                  const same = saved !== null && saved.id === findPlatformImageByReference(images, value)?.id
                  updateForm({ containerImage: same ? currentApp.containerImage : value })
                }}
                onContainerArgsChange={value => {
                  setDisplayEdit(null)
                  updateForm({ customContainerArgs: value })
                }}
                onDisplayChange={changeDisplay}
              />

              {canChangeSessionLimit || canChangeResources ? (
                <SettingsSection title={t('sectionLifecycle')}>
                  <AppLifecycleFields
                    disabled={saving.saving}
                    showSession={canChangeSessionLimit}
                    showResources={canChangeResources}
                    values={draft}
                    resourceLimits={resourceLimits}
                    onChange={updateRuntime}
                    modified={modified}
                    errors={{ ...saving.runtimeErrors, ...runtimeValidation.errors }}
                  />
                </SettingsSection>
              ) : null}
            </SettingsSections>
          </fieldset>
        </EditorFormContext.Provider>
        <UnsavedChanges
          changeCount={changeCount}
          dirty={hasUnsavedChanges}
          note={saveNote}
          saving={saving.saving}
          saved={saving.saved}
          saveDisabled={icon.preparing || isRuntimeInvalid || isDisplayInvalid || apk.uploading}
          onSave={() => void handleSave()}
          onDiscard={discard}
        />
      </PageContent>
    </EditorPage>
  )
}
