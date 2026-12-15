import {
  getRedroidDisplayDimensionsFromArgs,
  imageIncludesGooglePlayServices
} from '@rebroid/core/android/redroid-runtime'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { AppContainerRuntimeSection } from '@/features/applications/components/app-container-runtime-section'
import { DeviceDisplayRows } from '@/features/applications/components/device-form/device-display-rows'
import { useRuntimeImageDescription } from '@/features/applications/components/device-form/runtime-image-description'
import { appOutboundAccessMode } from '@/features/applications/domain/app-outbound-access'
import {
  findPlatformImageByReference,
  resolvePlatformImageRuntimeMetadata
} from '@/shared/model/runtime-image/runtime-image-metadata'
import { RuntimeImagePicker } from '@/shared/ui/runtime-image/runtime-image-picker'
import { SettingsBlock, SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { DeviceDisplayValues } from '@/features/applications/components/device-form/display-values'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { PlatformImage } from '@/shared/contracts/platform'

type AppManageEnvironmentSectionProps = {
  app: AppDefinition
  images: PlatformImage[]
  containerImage: string
  containerImageModified: boolean
  containerArgs: string
  containerArgsModified: boolean
  isRedroid: boolean
  display: DeviceDisplayValues
  displayModified: boolean
  displayErrors: Record<string, string[]>
  canChangeBaseImage: boolean
  canChangeContainerArgs: boolean
  canViewBackendDetails: boolean
  networkHref: string
  disabled: boolean
  onContainerImageChange: (value: string) => void
  onContainerArgsChange: (value: string) => void
  onDisplayChange: (patch: Partial<DeviceDisplayValues>) => void
}

const describeImage = (
  runtimeImageDescription: ReturnType<typeof useRuntimeImageDescription>,
  images: PlatformImage[],
  reference: string
) => {
  const image = findPlatformImageByReference(images, reference)
  if (!image) return runtimeImageDescription(null, null)
  const resolution = resolvePlatformImageRuntimeMetadata(image)
  return runtimeImageDescription(
    resolution.metadata.androidVersion ?? null,
    imageIncludesGooglePlayServices(
      { ...resolution, source: image.runtimeMetadataSource ?? resolution.source },
      image.labels
    )
  )
}

type EnvironmentTranslator = ReturnType<typeof useTranslations<'applications.manage.environment'>>

const describeTraffic = (t: EnvironmentTranslator, app: AppDefinition) => {
  const mode = appOutboundAccessMode(app)
  if (mode === 'unrestricted') return t('trafficUnrestricted')
  const count = app.networkPolicyAllowCidrs.length
  return mode === 'internet' ? t('trafficInternet', { count }) : t('trafficApproved', { count })
}

/** The image, display and network a device runs with. Image and display changes apply on its next start. */
export const AppManageEnvironmentSection = ({
  app,
  images,
  containerImage,
  containerImageModified,
  containerArgs,
  containerArgsModified,
  isRedroid,
  display,
  displayModified,
  displayErrors,
  canChangeBaseImage,
  canChangeContainerArgs,
  canViewBackendDetails,
  networkHref,
  disabled,
  onContainerImageChange,
  onContainerArgsChange,
  onDisplayChange
}: AppManageEnvironmentSectionProps) => {
  const t = useTranslations('applications.manage.environment')
  const runtimeImageDescription = useRuntimeImageDescription()
  const savedDisplay = getRedroidDisplayDimensionsFromArgs(app.containerArgs)
  let displayRow = null
  if (isRedroid && canChangeContainerArgs) {
    displayRow = (
      <DeviceDisplayRows
        values={display}
        onChange={onDisplayChange}
        isDefault={false}
        modified={displayModified}
        disabled={disabled}
        fieldErrors={displayErrors}
      />
    )
  } else if (isRedroid) {
    displayRow = (
      <SettingsItem
        title={t('display')}
        description={
          savedDisplay.dpi === undefined
            ? t('displayValue', { width: savedDisplay.width, height: savedDisplay.height })
            : t('displayValueDpi', { width: savedDisplay.width, height: savedDisplay.height, dpi: savedDisplay.dpi })
        }
      />
    )
  }

  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      {canChangeBaseImage ? (
        <SettingsField
          label={t('image')}
          description={
            containerImageModified ? t('imageModified') : describeImage(runtimeImageDescription, images, containerImage)
          }
          modified={containerImageModified}
          wide
        >
          <RuntimeImagePicker
            allowCustomReference
            images={images}
            value={containerImage}
            disabled={disabled}
            onChange={onContainerImageChange}
          />
        </SettingsField>
      ) : null}
      {!canChangeBaseImage && canViewBackendDetails ? (
        <SettingsItem
          title={t('image')}
          description={describeImage(runtimeImageDescription, images, app.containerImage)}
        >
          <span className='font-mono text-xs [overflow-wrap:anywhere]'>{app.containerImage}</span>
        </SettingsItem>
      ) : null}
      {displayRow}
      <SettingsItem
        title={t('outboundTraffic')}
        description={describeTraffic(t, app)}
      >
        <Button
          asChild
          variant='outline'
          size='sm'
        >
          <Link href={networkHref}>{t('network')}</Link>
        </Button>
      </SettingsItem>
      {canChangeContainerArgs ? (
        <SettingsBlock>
          <AppContainerRuntimeSection
            contentClassName='gap-4'
            containerImage={containerImage}
            showContainerImage={false}
            containerImageMode='readonly'
            showContainerArgs
            collapsibleArgs
            containerArgsLabel={t('runtimeArguments')}
            containerArgsValue={containerArgs}
            containerArgsModified={containerArgsModified}
            onContainerArgsChange={onContainerArgsChange}
            containerArgsDescription={isRedroid ? t('argsRedroid') : t('argsGeneric')}
            containerArgsPlaceholder={isRedroid ? 'androidboot.redroid_fps=30' : 'sleep infinity'}
          />
        </SettingsBlock>
      ) : null}
    </SettingsSection>
  )
}
