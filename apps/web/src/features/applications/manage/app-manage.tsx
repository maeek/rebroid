'use client'

import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { isRedroidRuntime } from '@rebroid/core/android/redroid-runtime'
import { IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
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
import { AppResourceHeader } from '@/features/applications/detail/app-resource-layout'
import { AppResourceNavigation } from '@/features/applications/detail/app-resource-navigation'
import { AppViewerStatusSection } from '@/features/applications/detail/app-viewer-status-section'
import { useApplicationViewerApp } from '@/features/applications/detail/application-viewer-context'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { useAppRuntimeValidation } from '@/features/applications/hooks/use-app-runtime-validation'
import { AppViewerDeleteAction } from '@/features/applications/viewer/actions/app-viewer-delete-action'
import { AppViewerHeading } from '@/features/applications/viewer/components/heading'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { failureToastFields, getDisplayErrorMessage } from '@/lib/error-utils'
import { setAppIconAction } from '@/server/app-icons/actions/set-app-icon-action'
import {
  updateApkAction,
  updateApplicationAction
} from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { listSelectableRuntimeImagesAction } from '@/server/orchestrator/platform/image-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { optimizeIconFile } from '@/shared/model/media/icon-metadata'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import {
  findPlatformImageByReference,
  runtimeKindForImageReference
} from '@/shared/model/runtime-image/runtime-image-metadata'
import {
  apkSizeLabel,
  isFileWithinApkLimit,
  useOrchestratorUiSettings
} from '@/shared/model/settings/use-orchestrator-ui-settings'
import { useResourceLimitBounds } from '@/shared/model/settings/use-resource-limit-bounds'
import { hasPermission } from '@/shared/permissions/permissions'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { PageContent } from '@/shared/ui/page/page-layout'
import { SettingsBlock, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { appRuntimeFields, type AppRuntimeFieldErrors } from '../model/app-runtime-settings'
import { AppConfigurationMenu } from './app-configuration-menu'
import { AppManageEnvironmentSection } from './app-manage-environment-section'
import { useAppManageApk } from './use-app-manage-apk'
import {
  appManageDraftFromApp,
  buildAppManageUpdateInput,
  mergeAppConfiguration,
  useAppManageDraft,
  type AppConfigurationSettings
} from './use-app-manage-draft'
import type { PlatformImage } from '@/shared/contracts/platform'

const sameDisplay = (left: DeviceDisplayValues, right: DeviceDisplayValues) => {
  const a = getDisplayConfig(left)
  const b = getDisplayConfig(right)
  return a !== null && b !== null && a.width === b.width && a.height === b.height && a.dpi === b.dpi
}

const customDisplayErrors = (values: DeviceDisplayValues) => {
  if (values.redroidDisplayProfileId !== 'custom') return {}
  const errors: Record<string, string[]> = {}
  for (const [, field] of customDisplayFields) {
    if (parseCustomDisplayValue(values[field]) === null) errors[field] = ['Enter a whole number greater than zero.']
  }
  return errors
}

type AppManageProps = {
  /** Lists the images an administrator may choose. Previews pass a fixed list instead of calling the server. */
  loadRuntimeImages?: () => Promise<PlatformImage[]>
}

export const AppManage = ({ loadRuntimeImages = listSelectableRuntimeImagesAction }: AppManageProps = {}) => {
  const {
    app: currentApp,
    setApp,
    permissions,
    initialSettings,
    isForeignOwnedApp,
    canViewAuditActivity
  } = useApplicationViewerApp()
  const [isSaving, setIsSaving] = useState(false)
  const [isPreparingIcon, setIsPreparingIcon] = useState(false)
  const [iconError, setIconError] = useState<string>()
  const [nameError, setNameError] = useState<string>()
  const [runtimeErrors, setRuntimeErrors] = useState<AppRuntimeFieldErrors>({})
  const [displayEdit, setDisplayEdit] = useState<DeviceDisplayValues | null>(null)
  const [images, setImages] = useState<PlatformImage[]>([])
  const nameInput = useRef<HTMLInputElement>(null)
  const configurationFields = useRef<HTMLFieldSetElement>(null)
  const router = useRouter()
  const settings = useOrchestratorUiSettings(initialSettings)
  const canChangeSessionLimit = hasPermission(permissions, 'applications:change-session-limit')
  const canChangeResources = hasPermission(permissions, 'applications:change-resources')
  const canChangeContainerArgs = hasPermission(permissions, 'applications:change-container-args')
  const canChangeBaseImage = hasPermission(permissions, 'applications:change-base-image')
  const canViewBackendDetails = hasPermission(permissions, 'applications:view-backend-details')
  const canViewLogs = hasPermission(permissions, 'applications:view-logs')
  const canDelete = hasPermission(permissions, 'applications:delete')
  const {
    discardChanges,
    displayApp,
    draft,
    modified,
    isDirty: isDraftDirty,
    isIconDirty,
    isSettingsDirty,
    resetIcon,
    resetSettings,
    updateForm,
    updateIcon
  } = useAppManageDraft(currentApp, {
    canChangeBaseImage,
    canChangeSessionLimit,
    canChangeResources,
    canChangeContainerArgs
  })
  const apk = useAppManageApk({
    maxApkUploadSizeMb: settings.maxApkUploadSizeMb,
    canReplace: !isForeignOwnedApp && hasPermission(permissions, 'applications:update-apk'),
    canUpload: hasPermission(permissions, 'applications:upload-apk')
  })
  const saveFeedback = useSaveFeedback(JSON.stringify(draft))
  const profilesHref = appResourceHref(currentApp.id, 'profiles')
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
  const displayErrors = displayEdit ? customDisplayErrors(displayEdit) : {}
  const isDisplayInvalid = Object.keys(displayErrors).length > 0
  const displayModified = isDisplayInvalid || !sameDisplay(display, savedDisplay)
  const isDirty = isDraftDirty || apk.selected !== null
  const changeCount = Object.values(modified).filter(Boolean).length + (isIconDirty ? 1 : 0) + (apk.selected ? 1 : 0)
  const isRunning = currentApp.status === 'running'
  const restartsRuntime =
    modified.containerImage || modified.customContainerArgs || modified.memoryLimitMb || modified.cpuLimitCpus
  let saveNote: string | undefined
  if (apk.selected) saveNote = isRunning ? 'APK installs right after saving' : 'APK installs on next start'
  else if (restartsRuntime) saveNote = isRunning ? 'Applies after the next restart' : 'Applies on next start'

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
    setRuntimeErrors(current => {
      const next = { ...current }
      for (const field of appRuntimeFields) {
        if (patch[field] !== undefined) delete next[field]
      }
      return next
    })
    updateForm(patch)
  }

  const changeDisplay = (patch: Partial<DeviceDisplayValues>) => {
    const next = { ...display, ...patch }
    setDisplayEdit(next)
    const config = getDisplayConfig(next)
    if (config) updateForm({ customContainerArgs: withDisplayArgs(draft.customContainerArgs, config) })
  }

  const changeIcon = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || isPreparingIcon) return
    if (!isFileWithinApkLimit(file, settings.maxApkUploadSizeMb)) {
      setIconError(`Choose an image under ${apkSizeLabel(settings.maxApkUploadSizeMb)}.`)
      return
    }
    setIconError(undefined)
    setIsPreparingIcon(true)
    try {
      updateIcon(await optimizeIconFile(file))
    } catch (cause) {
      setIconError(getDisplayErrorMessage(cause, 'Could not prepare the icon.'))
    } finally {
      setIsPreparingIcon(false)
    }
  }

  let iconAction: { label: string; run: () => void } | undefined
  if (isIconDirty) iconAction = { label: 'Undo icon change', run: resetIcon }
  else if (draft.icon) iconAction = { label: 'Remove icon', run: () => updateIcon(null) }

  const discard = () => {
    discardChanges()
    apk.clear()
    setDisplayEdit(null)
    setRuntimeErrors({})
    setNameError(undefined)
    setIconError(undefined)
  }

  const handleSave = async () => {
    if (!isDirty || isSaving || isPreparingIcon || isDisplayInvalid) return
    if (Object.keys(runtimeValidation.validate()).length > 0) return
    saveFeedback.resetSaveFeedback()
    setIsSaving(true)
    setNameError(undefined)
    setRuntimeErrors({})
    setIconError(undefined)
    let savedApp = currentApp
    try {
      if (isSettingsDirty) {
        const result = await updateApplicationAction(currentApp.id, buildAppManageUpdateInput(draft, modified))
        if (!result.ok && result.error.fieldErrors) {
          const errors = result.error.fieldErrors
          const nextRuntimeErrors: AppRuntimeFieldErrors = {}
          for (const field of appRuntimeFields) {
            if (errors[field]?.length) nextRuntimeErrors[field] = errors[field].join(' ')
          }
          if (errors.name?.length || Object.keys(nextRuntimeErrors).length > 0) {
            setNameError(errors.name?.join(' '))
            setRuntimeErrors(nextRuntimeErrors)
            return
          }
        }
        const nextApp = mapAndroidApplicationToAppDefinition(unwrapActionResult(result))
        savedApp = mergeAppConfiguration(nextApp, currentApp)
        setApp(current => mergeAppConfiguration(nextApp, current ?? currentApp))
        resetSettings()
        setDisplayEdit(null)
        if (nextApp.name !== currentApp.name) notifyRecentAppsUpdated()
      }
      if (isIconDirty) {
        try {
          const icon = unwrapActionResult(await setAppIconAction(currentApp.id, draft.icon))
          savedApp = { ...savedApp, icon }
          setApp(current => (current ? { ...current, icon } : current))
          resetIcon()
          notifyRecentAppsUpdated()
        } catch (error) {
          const message = getDisplayErrorMessage(error, 'Could not save the icon change.')
          setIconError(isSettingsDirty ? `Other settings were saved. ${message}` : message)
          return
        }
      }
      if (apk.selected) {
        try {
          unwrapActionResult(await updateApkAction(currentApp.id, apk.selected.id))
          apk.clear()
        } catch (error) {
          const message = getDisplayErrorMessage(error, 'Could not change the APK.')
          apk.setError(isSettingsDirty || isIconDirty ? `Other settings were saved. ${message}` : message)
          return
        }
      }
      saveFeedback.confirmSaved(JSON.stringify(appManageDraftFromApp(savedApp)))
      router.refresh()
    } catch (error) {
      toast({
        title: 'Could not save the device',
        ...failureToastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsSaving(false)
    }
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
                  {canDelete ? (
                    <AppViewerDeleteAction
                      app={displayApp}
                      initialSettings={initialSettings}
                      renderTrigger={({ disabled, label, onClick }) => (
                        <AppConfigurationMenu
                          deviceId={currentApp.id}
                          profilesHref={profilesHref}
                        >
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            disabled={disabled}
                            onSelect={onClick}
                            className='text-danger'
                          >
                            <IconTrash className='size-4' />
                            {label}
                          </DropdownMenuItem>
                        </AppConfigurationMenu>
                      )}
                    />
                  ) : (
                    <AppConfigurationMenu
                      deviceId={currentApp.id}
                      profilesHref={profilesHref}
                    />
                  )}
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
                Owner: {currentApp.ownerDisplayName ?? currentApp.ownerUserId ?? 'Unknown'}
              </Badge>
            </Visible>
          </div>
          <AppViewerStatusSection
            app={currentApp}
            canDiagnose={canViewBackendDetails || (canViewLogs && !isForeignOwnedApp)}
          />
        </div>
        <EditorFormContext.Provider value={false}>
          <fieldset
            ref={configurationFields}
            className='w-full min-w-0 pb-16'
            disabled={isSaving}
            onInput={runtimeValidation.onInput}
          >
            <SettingsSections>
              <SettingsSection title='Device'>
                <DeviceNameRow
                  name={draft.name}
                  modified={modified.name || isIconDirty}
                  error={nameError}
                  disabled={isSaving}
                  inputRef={nameInput}
                  onNameChange={value => {
                    setNameError(undefined)
                    updateForm({ name: value })
                  }}
                  icon={{
                    iconPreview: draft.icon,
                    autoExtractIcon: false,
                    pending: isPreparingIcon,
                    disabled: isForeignOwnedApp,
                    error: iconError,
                    onIconChange: event => void changeIcon(event),
                    action: iconAction
                  }}
                />
              </SettingsSection>

              <SettingsSection title='App'>
                <DeviceApkRow
                  uploadedApk={apk.selected}
                  currentFile={
                    currentApp.apkOriginalName
                      ? { name: currentApp.apkOriginalName, detail: currentApp.apkPackageName ?? undefined }
                      : null
                  }
                  label='APK'
                  description={
                    isRunning
                      ? 'Saving a new APK installs it right away on this running device.'
                      : 'A new APK installs the next time the device starts.'
                  }
                  clearLabel='Undo'
                  modified={apk.selected !== null}
                  pendingApkName={apk.pendingName}
                  isUploadingApk={apk.uploading}
                  apkUploadProgress={apk.progress}
                  apkUploadTransfer={apk.transfer}
                  onApkSelect={file => void apk.upload(file)}
                  onSavedApkSelect={apk.choose}
                  onClearApk={apk.selected ? apk.clear : undefined}
                  uploadDisabled={isForeignOwnedApp || !hasPermission(permissions, 'applications:upload-apk')}
                  disabled={isSaving || isForeignOwnedApp || !hasPermission(permissions, 'applications:update-apk')}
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
                disabled={isSaving}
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
                <SettingsSection title='Lifecycle and resources'>
                  <SettingsBlock>
                    <AppLifecycleFields
                      disabled={isSaving}
                      showSession={canChangeSessionLimit}
                      showResources={canChangeResources}
                      values={draft}
                      resourceLimits={resourceLimits}
                      onChange={updateRuntime}
                      modified={modified}
                      errors={{ ...runtimeErrors, ...runtimeValidation.errors }}
                    />
                  </SettingsBlock>
                </SettingsSection>
              ) : null}
            </SettingsSections>
          </fieldset>
        </EditorFormContext.Provider>
        <UnsavedChangesBar
          changeCount={changeCount}
          note={saveNote}
          saving={isSaving}
          saved={saveFeedback.saved}
          saveDisabled={isPreparingIcon || isRuntimeInvalid || isDisplayInvalid || apk.uploading}
          onSave={() => void handleSave()}
          onDiscard={discard}
        />
      </PageContent>
      <UnsavedChangesGuard
        dirty={isDirty || isRuntimeInvalid || isPreparingIcon || apk.uploading}
        onDiscard={discard}
      />
    </EditorPage>
  )
}
