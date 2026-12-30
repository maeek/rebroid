'use client'

import { FormEvent, useEffect, useId, useRef, useState } from 'react'
import { getRedroidDisplayProfile, imageIncludesGooglePlayServices } from '@rebroid/core/android/redroid-runtime'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useTopLoader } from 'nextjs-toploader'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { EditorFormContext } from '@/components/ui/editor-form-context'
import { Notice } from '@/components/ui/notice'
import { DeviceApkRow, GooglePlayIncluded } from '@/features/applications/components/device-form/device-apk-row'
import { displayKind } from '@/features/applications/components/device-form/device-display-rows'
import { DeviceNameRow } from '@/features/applications/components/device-form/device-name-row'
import { getCustomDisplayConfig } from '@/features/applications/components/device-form/display-values'
import { parseOutboundDestinations } from '@/features/applications/components/outbound-destinations'
import { DefinitionFileButton } from '@/features/applications/definition/definition-file-button'
import { describeDefinitionError } from '@/features/applications/definition/device-definition'
import { useAppRuntimeValidation } from '@/features/applications/hooks/use-app-runtime-validation'
import { useEgressGatewayOptions } from '@/hooks/use-egress-gateways'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { sendBff } from '@/lib/http/bff'
import { submitCreateApplicationAction } from '@/server/orchestrator/applications/actions/configuration/create-update-actions'
import { isActionResult } from '@/shared/actions/action-result'
import { unconfirmedAppCreationMessage } from '@/shared/contracts/application'
import { isApplicationId } from '@/shared/model/application-id'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import {
  findPlatformImageByReference,
  resolvePlatformImageRuntimeMetadata,
  runtimeKindForImageReference
} from '@/shared/model/runtime-image/runtime-image-metadata'
import { useOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { useResourceLimitBounds } from '@/shared/model/settings/use-resource-limit-bounds'
import { pagePath } from '@/shared/navigation/path'
import { resolveDeviceConfigAccess } from '@/shared/permissions/device-config'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { SettingsBlock, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { CreateAppEnvironmentSection } from './create-app-environment-section'
import {
  appNameFromApk,
  buildCreateApplicationInput,
  getInitialCreateAppFormValues,
  validateCreateAppDraft
} from './create-app-form-model'
import { CreateAppGooglePlayGuidance } from './create-app-google-play-guidance'
import { CreateAppImportNotice, type CreateAppImport } from './create-app-import-notice'
import { getCreateAppReadiness, type CreateAppReadinessInput } from './create-app-readiness'
import { CreateAppSummary } from './create-app-summary'
import { useCreateAppMediaDraft } from './hooks/use-create-app-media-draft'
import { useDeviceDefinitionImport } from './hooks/use-device-definition-import'
import type { CreateAppFormValues } from './create-app-form.types'
import type { UploadedApk } from '@/shared/contracts/application'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { DefaultImagePlayServices } from '@rebroid/core/contracts/android-devices'

type CreateAppFormProps = {
  loading?: boolean
  images: PlatformImage[]
  /** Why `images` is empty, when the container engine has not answered or could not. */
  imagesRead?: 'waiting' | 'failed'
  initialContainerImage?: string
  defaultImagePlayServices?: DefaultImagePlayServices | null
  playServicesWaiting?: boolean
  initialSettings: OrchestratorUiSettings
  permissions: PermissionMap
  initialUploadedApk?: UploadedApk | null
  canBuildImages: boolean
  /** Platform administrators can add egress gateways from the internet route. */
  canManageGateways?: boolean
  apkSelectionUnavailable?: boolean
  /** Values to start from instead of the defaults, such as those read from a device definition. */
  initialValues?: CreateAppFormValues
  /** Says which file filled the form and what it could not apply. */
  importNotice?: CreateAppImport
  /** One-time session storage key of a definition picked on the Devices page. */
  importKey?: string
}

/**
 * Discard starts over from a blank form, so a preselected APK is dropped as well. Importing a file starts
 * over from the file's values; a file that cannot be imported leaves the form as it was.
 */
export const CreateAppForm = (props: CreateAppFormProps) => {
  const t = useTranslations('applications.create.form')
  const tDefinition = useTranslations('applications.definition')
  const [discards, setDiscards] = useState(0)
  const failedImport = useRef<ReturnType<typeof toast>>(undefined)
  const definitionImport = useDeviceDefinitionImport({
    // The images say which values of the file apply.
    importKey: props.imagesRead === 'waiting' ? undefined : props.importKey,
    images: props.images,
    initialSettings: props.initialSettings,
    permissions: props.permissions,
    onImported: () => {
      failedImport.current?.dismiss()
      setDiscards(count => count + 1)
    },
    onFailed: error => {
      failedImport.current = toast({
        title: t('importFailedTitle'),
        description: t('importFailedDescription', { error: describeDefinitionError(tDefinition, error) }),
        variant: 'danger'
      })
    }
  })
  const { imported } = definitionImport
  // The props describe only the first mount; later mounts start from the imported file or a blank form.
  let start: Pick<
    CreateAppFormProps,
    'initialValues' | 'importNotice' | 'initialUploadedApk' | 'apkSelectionUnavailable'
  > = { initialUploadedApk: null, apkSelectionUnavailable: false }
  if (imported)
    start = { initialValues: imported.values, importNotice: imported.notice, initialUploadedApk: imported.apk }
  else if (discards === 0) start = props
  return (
    <CreateAppFormContent
      key={discards}
      {...props}
      initialValues={start.initialValues}
      importNotice={start.importNotice}
      initialUploadedApk={start.initialUploadedApk}
      apkSelectionUnavailable={start.apkSelectionUnavailable}
      definitionImport={definitionImport}
      onDiscard={() => {
        definitionImport.clear()
        setDiscards(count => count + 1)
      }}
    />
  )
}

const CreateAppFormContent = ({
  images,
  imagesRead,
  initialContainerImage,
  defaultImagePlayServices,
  playServicesWaiting = false,
  initialSettings,
  permissions,
  initialUploadedApk,
  canBuildImages,
  canManageGateways = false,
  apkSelectionUnavailable = false,
  loading = false,
  initialValues,
  importNotice,
  definitionImport,
  onDiscard
}: CreateAppFormProps & {
  definitionImport: ReturnType<typeof useDeviceDefinitionImport>
  onDiscard: () => void
}) => {
  const t = useTranslations('applications.create.form')
  const tValidation = useTranslations('applications.create.validation')
  const tDestinations = useTranslations('applications.components.outboundDestinations')
  const tReadiness = useTranslations('applications.create.readiness')
  const failureText = useFailureText()
  const topLoader = useTopLoader()
  const createFormId = useId()
  const settings = useOrchestratorUiSettings(initialSettings)
  const { isFeatureEnabled, getFeature } = useFeatureFlags()
  const access = resolveDeviceConfigAccess(permissions, isFeatureEnabled)
  const { canChangeBaseImage, canChangeSessionLimit, canChangeResources, canChangeContainerArgs, canUseInternet } =
    access
  const canConfigureEgress = access.networkAccessEditable
  const canUseEgressGateways = access.egressGatewaysSelectable
  const initialImage = (canChangeBaseImage && initialContainerImage?.trim()) || settings.defaultContainerImage
  const defaultValues = getInitialCreateAppFormValues(settings)
  const [formValues, setFormValues] = useState<CreateAppFormValues>(() => {
    if (initialValues) {
      // A file without a name takes the name of the APK it selected, as picking that APK would.
      if (initialValues.name || !initialUploadedApk) return initialValues
      return { ...initialValues, name: appNameFromApk(initialUploadedApk.originalName, initialUploadedApk) }
    }
    const initial = defaultValues
    return {
      ...initial,
      name: initialUploadedApk ? appNameFromApk(initialUploadedApk.originalName, initialUploadedApk) : initial.name,
      containerImage: initialImage
    }
  })
  const [creationPhase, setCreationPhase] = useState<'idle' | 'creating' | 'opening'>('idle')
  const isCreating = creationPhase !== 'idle'
  const [nameEdited, setNameEdited] = useState(Boolean(initialValues?.name))
  const [destinationDraft, setDestinationDraft] = useState(
    () => initialValues?.networkPolicyAllowCidrs.join('\n') ?? ''
  )
  const [failure, setFailure] = useState<{
    message: string
    requestId?: string
    hasFieldErrors?: boolean
    focusName?: boolean
  } | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})
  const submitting = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const failureSummary = useRef<HTMLDivElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const router = useRouter()
  // The loading form keeps the field's shape without asking the server.
  const egressGateways = useEgressGatewayOptions(canUseEgressGateways && !loading)
  const selectedImage = findPlatformImageByReference(images, formValues.containerImage)
  const selectedImageMetadata = selectedImage ? resolvePlatformImageRuntimeMetadata(selectedImage) : null
  const runtimeKind =
    selectedImageMetadata?.metadata.runtimeKind ?? runtimeKindForImageReference(images, formValues.containerImage)
  const isRedroidRuntime = runtimeKind === 'redroid'
  let imageIncludesGooglePlay: boolean | null = null
  if (
    formValues.containerImage === settings.defaultContainerImage &&
    defaultImagePlayServices?.image === settings.defaultContainerImage
  ) {
    imageIncludesGooglePlay = defaultImagePlayServices.includesGooglePlay
  } else if (selectedImage && selectedImageMetadata && formValues.containerImage !== settings.defaultContainerImage) {
    imageIncludesGooglePlay = imageIncludesGooglePlayServices(
      { ...selectedImageMetadata, source: selectedImage.runtimeMetadataSource ?? selectedImageMetadata.source },
      selectedImage.labels
    )
  }
  const imagesWaiting = imagesRead === 'waiting'
  // Says nothing about Google Play services before the image is known.
  const imageUnread = imageIncludesGooglePlay === null && (imagesWaiting || playServicesWaiting)
  const showSessionSection = canChangeSessionLimit
  const showResourcesSection = canChangeResources
  const resourceLimits = useResourceLimitBounds(showResourcesSection && !loading)
  const runtimeValidation = useAppRuntimeValidation(
    form,
    formValues,
    {
      inactivityTimeoutSeconds: showSessionSection && !loading,
      memoryLimitMb: showResourcesSection && !loading,
      cpuLimitCpus: showResourcesSection && !loading
    },
    resourceLimits
  )
  const customDisplayConfig =
    formValues.redroidDisplayProfileId === 'custom' ? getCustomDisplayConfig(formValues) : undefined

  useValueChange([initialImage, settings.defaultInactivityTimeoutSeconds], () => {
    // Values from a file are explicit, so new platform defaults leave them alone.
    if (initialValues) return
    setFormValues(current => ({
      ...current,
      containerImage: initialImage,
      inactivityTimeoutSeconds: String(settings.defaultInactivityTimeoutSeconds),
      redroidExtraArgs: '',
      customContainerArgs: ''
    }))
  })

  useEffect(() => {
    if (failure?.focusName) nameInput.current?.focus()
    else if (failure) failureSummary.current?.focus()
  }, [failure])

  const clearFieldErrors = (...fields: string[]) => {
    setFieldErrors(current => Object.fromEntries(Object.entries(current).filter(([field]) => !fields.includes(field))))
  }

  const updateFormValues = (patch: Partial<CreateAppFormValues>) => {
    setFormValues(current => ({ ...current, ...patch }))
    if (patch.name !== undefined) setNameEdited(true)
    const keys = Object.keys(patch)
    if (
      (patch.redroidDisplayProfileId && patch.redroidDisplayProfileId !== 'custom') ||
      patch.containerImage !== undefined
    ) {
      keys.push('redroidCustomDisplayWidth', 'redroidCustomDisplayHeight', 'redroidCustomDisplayDpi')
    }
    if (
      patch.redroidDisplayProfileId !== undefined ||
      patch.redroidExtraArgs !== undefined ||
      patch.redroidCustomDisplayWidth !== undefined ||
      patch.redroidCustomDisplayHeight !== undefined ||
      patch.redroidCustomDisplayDpi !== undefined ||
      patch.customContainerArgs !== undefined ||
      patch.containerImage !== undefined
    ) {
      keys.push('containerArgs')
    }
    clearFieldErrors(...keys)
  }

  const { apk, icon } = useCreateAppMediaDraft({
    initialUploadedApk,
    apkSelectionUnavailable,
    maxApkUploadSizeMb: settings.maxApkUploadSizeMb,
    disabled: loading || isCreating,
    canUploadApk: hasPermission(permissions, 'applications:upload-apk'),
    clearApkFieldError: () => clearFieldErrors('uploadedApkId'),
    onApkApplied: selectedApk => {
      if (!nameInput.current?.value.trim()) {
        updateFormValues({ name: appNameFromApk(selectedApk.originalName, selectedApk) })
      }
    }
  })
  const { uploadedApk } = apk
  const { iconPreview } = icon
  const apkVerdict = uploadedApk?.googlePlayServices.verdict
  const apkNeedsGooglePlay = apkVerdict === 'required' || apkVerdict === 'likely'
  // A satisfied requirement shows inline on the APK; anything else needs the guidance and its next step.
  const showGooglePlayGuidance =
    uploadedApk !== null &&
    !imageUnread &&
    (apkNeedsGooglePlay ? imageIncludesGooglePlay !== true : !imageIncludesGooglePlay)
  const firewall = getFeature('feature.firewall')
  const firewallUnavailable = firewall !== undefined && (!firewall.enabled || !firewall.supported)
  const needsInternetPermission = firewallUnavailable && !canUseInternet
  const restrictedNetwork =
    !firewallUnavailable && (!canConfigureEgress || !canUseInternet || formValues.networkPolicyEnabled)
  const displayProfile = getRedroidDisplayProfile(formValues.redroidDisplayProfileId)
  const customDisplay = formValues.redroidDisplayProfileId === 'custom'
  const display = customDisplay ? (customDisplayConfig ?? null) : displayProfile
  const displayKindLabel = t(`displayKind.${displayKind(formValues.redroidDisplayProfileId)}`)
  const androidVersion = selectedImageMetadata?.metadata.androidVersion ?? null
  const networkSummary = restrictedNetwork ? t('networkSummary.restricted') : null
  const trimmedName = formValues.name.trim()
  const isBusy = isCreating || apk.isUploadingApk || icon.pending || definitionImport.pending
  // Anything beyond a blank form, a preselected APK included, is worth a Create bar in the navigation's place.
  const edited =
    JSON.stringify(formValues) !== JSON.stringify({ ...defaultValues, containerImage: initialImage }) ||
    uploadedApk !== null ||
    apk.isUploadingApk ||
    icon.onClearIcon !== undefined
  const destinations = parseOutboundDestinations(
    canConfigureEgress && formValues.networkPolicyEnabled ? destinationDraft : '',
    canUseInternet,
    tDestinations
  )
  const draftErrors = {
    ...validateCreateAppDraft(tValidation, formValues, isRedroidRuntime && canChangeContainerArgs),
    ...(destinations.error ? { networkPolicyAllowCidrs: [destinations.error] } : {}),
    // "Through an egress gateway" without a gateway would quietly start the device Direct.
    ...(canUseEgressGateways && formValues.egressGatewayId === '' ? { egressGatewayId: [t('chooseGateway')] } : {})
  }
  const visibleErrors: Record<string, string[]> = { ...fieldErrors, ...draftErrors }
  const fieldError = (field: string) => visibleErrors[field]?.join(' ')
  const hasFieldErrors = Object.keys(fieldErrors).length > 0 || Object.keys(runtimeValidation.errors).length > 0

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (isBusy || submitting.current || loading || imagesWaiting || needsInternetPermission) return

    const runtimeErrors = runtimeValidation.validate()
    setFieldErrors(draftErrors)
    if (Object.keys(draftErrors).length > 0 || Object.keys(runtimeErrors).length > 0) {
      setFailure({ message: t('reviewFields'), hasFieldErrors: true })
      return
    }

    setFailure(null)
    submitting.current = true
    setCreationPhase('creating')
    topLoader.start()
    topLoader.setProgress(0.1)

    try {
      const result = await submitCreateApplicationAction(
        buildCreateApplicationInput({
          canChangeBaseImage,
          canChangeContainerArgs,
          canChangeResources,
          canChangeSessionLimit,
          canConfigureEgress,
          canUseInternet,
          canUseEgressGateways,
          customDisplayConfig,
          isRedroidRuntime,
          runtimeKind,
          trimmedName,
          uploadedApk,
          values: { ...formValues, networkPolicyAllowCidrs: destinations.cidrs ?? formValues.networkPolicyAllowCidrs }
        })
      )

      if (!isActionResult(result)) throw new Error('Invalid create-app action result')
      if (!result.ok) {
        topLoader.done(true)
        const errors = result.error.fieldErrors ?? {}
        setFailure({ ...result.error, hasFieldErrors: Object.keys(errors).length > 0, focusName: Boolean(errors.name) })
        setFieldErrors(errors)
        return
      }
      const createdApp = result.data
      if (!isApplicationId(createdApp?.id)) {
        topLoader.done(true)
        setFailure({ message: unconfirmedAppCreationMessage, requestId: result.requestId })
        return
      }
      const destination = pagePath('/machines/android/[slug]', { slug: createdApp.id })
      setCreationPhase('opening')
      topLoader.setProgress(1)
      toast({
        title: t('created'),
        description: iconPreview ? t('createdIconSaving') : t('createdTrack'),
        variant: 'success'
      })
      router.push(destination)
      if (iconPreview) {
        void sendBff<string | null>(`/api/bff/devices/${createdApp.id}/icon`, { icon: iconPreview }, 'PATCH').then(
          savedIcon => {
            if (!savedIcon) return
            if (window.location.pathname === destination) router.refresh()
            toast({ title: t('iconSaved'), variant: 'success' })
          },
          error => {
            toast({
              title: t('iconSaveFailed'),
              ...failureText.toastFields(error, t('iconSaveFailedHint')),
              variant: 'danger'
            })
          }
        )
      }
    } catch {
      topLoader.done(true)
      setFailure({ message: unconfirmedAppCreationMessage })
    } finally {
      submitting.current = false
      setCreationPhase(current => (current === 'opening' ? current : 'idle'))
    }
  }

  let googlePlay: CreateAppReadinessInput['googlePlay'] = 'not-needed'
  if (apkNeedsGooglePlay && imageIncludesGooglePlay === true) googlePlay = 'included'
  else if (apkNeedsGooglePlay && imageIncludesGooglePlay === false) googlePlay = 'missing'
  else if (apkNeedsGooglePlay && !imageUnread) googlePlay = 'unconfirmed'
  const invalidFields = new Set(
    [...Object.keys(visibleErrors), ...Object.keys(runtimeValidation.errors)].filter(field => field !== 'name')
  )
  const readiness = getCreateAppReadiness(tReadiness, {
    name: formValues.name,
    nameValid: !visibleErrors.name,
    apk: { name: uploadedApk?.originalName ?? null, uploadingName: apk.isUploadingApk ? apk.pendingApkName : null },
    googlePlay,
    iconPending: icon.pending,
    needsInternetPermission,
    invalidFieldCount: invalidFields.size
  })
  const selectedGateway = canUseEgressGateways
    ? egressGateways.options.find(option => option.id === formValues.egressGatewayId)
    : undefined
  const summaryFacts = [
    [
      androidVersion ? t('facts.android', { version: androidVersion }) : null,
      isRedroidRuntime ? displayKindLabel : t('facts.displayFromImage')
    ]
      .filter(Boolean)
      .join(' · '),
    [
      restrictedNetwork ? t('facts.approvedTraffic') : t('facts.unrestrictedTraffic'),
      selectedGateway ? t('facts.throughGateway', { gateway: selectedGateway.name }) : null
    ]
      .filter(Boolean)
      .join(' · ')
  ]

  return (
    <>
      <CompactPageHeader
        page='/machines/new/android'
        description={t('description')}
        actions={
          <DefinitionFileButton
            // Importing starts the form over, so it waits for uploads that would be lost.
            disabled={loading || imagesWaiting || isCreating || apk.isUploadingApk || icon.pending}
            pending={definitionImport.pending}
            onFile={file => void definitionImport.importFile(file, { confirmReplace: edited })}
          />
        }
      />
      <PageContent>
        <form
          ref={form}
          id={createFormId}
          aria-label={t('title')}
          className={createPageClassName}
          noValidate
          onInput={runtimeValidation.onInput}
          onSubmit={event => void handleSubmit(event)}
        >
          {/* The editor page stacks every field; this form uses settings rows with labels beside controls. */}
          <EditorFormContext.Provider value={false}>
            <div className={createPageGridClassName}>
              <SettingsSections>
                {failure ? (
                  <div
                    ref={failureSummary}
                    tabIndex={-1}
                  >
                    <Notice
                      tone='danger'
                      title={t('failureTitle')}
                      description={failure.hasFieldErrors && !hasFieldErrors ? t('retryWithUpdates') : failure.message}
                      actions={
                        hasFieldErrors ? (
                          <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            onClick={() => {
                              const controls = form.current?.querySelectorAll<HTMLElement>('[aria-invalid="true"]')
                              const first = Array.from(controls ?? []).find(
                                control => !control.closest('[hidden], [inert], [aria-hidden="true"], :disabled')
                              )
                              first?.focus()
                            }}
                          >
                            {t('goToFirstError')}
                          </Button>
                        ) : null
                      }
                    >
                      {failure.requestId ? (
                        <p className='text-xs text-foreground-muted'>{t('requestId', { id: failure.requestId })}</p>
                      ) : null}
                    </Notice>
                  </div>
                ) : null}
                {importNotice ? <CreateAppImportNotice notice={importNotice} /> : null}
                {needsInternetPermission && (
                  <Notice
                    tone='warning'
                    title={t('internetPermissionTitle')}
                  >
                    {t('internetPermissionBody')}
                  </Notice>
                )}

                <SettingsSection title={t('deviceSection')}>
                  <DeviceNameRow
                    name={formValues.name}
                    onNameChange={name => updateFormValues({ name })}
                    error={nameEdited || formValues.name || fieldErrors.name ? fieldError('name') : undefined}
                    disabled={loading || isCreating}
                    inputRef={nameInput}
                    icon={icon}
                  />
                </SettingsSection>

                <SettingsSection title={t('appSection')}>
                  <DeviceApkRow
                    {...apk}
                    onClearApk={apk.onClearApk}
                    disabled={loading || isCreating}
                    error={apk.apkError ?? fieldError('uploadedApkId')}
                    status={googlePlay === 'included' ? <GooglePlayIncluded /> : null}
                  />
                  {showGooglePlayGuidance ? (
                    <SettingsBlock>
                      <CreateAppGooglePlayGuidance
                        uploadedApk={uploadedApk}
                        images={images}
                        selectedImage={formValues.containerImage}
                        imageIncludesGooglePlay={imageIncludesGooglePlay}
                        canChangeImage={canChangeBaseImage}
                        canBuildImages={canBuildImages}
                        onUseImage={image => updateFormValues({ containerImage: image })}
                      />
                    </SettingsBlock>
                  ) : null}
                </SettingsSection>

                <CreateAppEnvironmentSection
                  values={formValues}
                  defaults={{
                    containerImage: initialImage,
                    redroidDisplayProfileId: defaultValues.redroidDisplayProfileId
                  }}
                  onChange={updateFormValues}
                  images={images}
                  imagesRead={imagesRead}
                  imageUnread={imageUnread}
                  disabled={loading || isCreating}
                  isRedroidRuntime={isRedroidRuntime}
                  androidVersion={androidVersion}
                  imageIncludesGooglePlay={imageIncludesGooglePlay}
                  canChangeBaseImage={canChangeBaseImage}
                  canChangeContainerArgs={canChangeContainerArgs}
                  canConfigureEgress={canConfigureEgress}
                  canUseInternet={canUseInternet}
                  networkSummary={networkSummary}
                  egressGateways={canUseEgressGateways ? egressGateways : undefined}
                  canManageGateways={canManageGateways}
                  destinations={destinationDraft}
                  onDestinationsChange={text => {
                    setDestinationDraft(text)
                    clearFieldErrors('networkPolicyAllowCidrs')
                  }}
                  lifecycle={{
                    showSession: showSessionSection,
                    showResources: showResourcesSection,
                    resourceLimits,
                    errors: {
                      inactivityTimeoutSeconds:
                        runtimeValidation.errors.inactivityTimeoutSeconds ?? fieldError('inactivityTimeoutSeconds'),
                      memoryLimitMb: runtimeValidation.errors.memoryLimitMb ?? fieldError('memoryLimitMb'),
                      cpuLimitCpus: runtimeValidation.errors.cpuLimitCpus ?? fieldError('cpuLimitCpus')
                    }
                  }}
                  fieldError={fieldError}
                  visibleErrors={visibleErrors}
                />
              </SettingsSections>

              <CreateAppSummary
                formId={createFormId}
                name={formValues.name}
                icon={iconPreview}
                facts={summaryFacts}
                display={isRedroidRuntime ? display : undefined}
                installsApk={uploadedApk !== null}
                readiness={readiness}
                creating={isCreating}
                pendingLabel={creationPhase === 'opening' ? t('opening') : t('creating')}
                disabled={loading || imagesWaiting || isBusy}
                takeover={edited || isCreating}
                onDiscard={edited && !isCreating ? onDiscard : undefined}
              />
            </div>
          </EditorFormContext.Provider>
        </form>
      </PageContent>
      <ConfirmMutationDialog
        open={definitionImport.awaitingReplace !== null}
        tone='warning'
        title={t('replaceTitle')}
        description={t('replaceDescription', { file: definitionImport.awaitingReplace ?? t('replaceFileFallback') })}
        confirmLabel={t('replaceConfirm')}
        cancelLabel={t('replaceCancel')}
        onConfirm={() => void definitionImport.replace()}
        onOpenChange={open => {
          if (!open) definitionImport.keepEntered()
        }}
      />
    </>
  )
}
