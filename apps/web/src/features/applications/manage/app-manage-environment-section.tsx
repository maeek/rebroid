import {
  getRedroidDisplayDimensionsFromArgs,
  imageIncludesGooglePlayServices
} from '@rebroid/android-application-core/redroid-runtime'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { AppContainerRuntimeSection } from '@/features/applications/components/app-container-runtime-section'
import { DeviceDisplayRows } from '@/features/applications/components/device-form/device-display-rows'
import { runtimeImageDescription } from '@/features/applications/components/device-form/runtime-image-description'
import {
  findPlatformImageByReference,
  resolvePlatformImageRuntimeMetadata
} from '@/shared/model/runtime-image/runtime-image-metadata'
import { RuntimeImagePicker } from '@/shared/ui/runtime-image/runtime-image-picker'
import { SettingsBlock, SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { DeviceDisplayValues } from '@/features/applications/components/device-form/display-values'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { PlatformImage } from '@/shared/contracts/platform'

const wideControlClassName = 'w-full max-w-md @min-[64rem]/settings-panel:max-w-xl'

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

const describeImage = (images: PlatformImage[], reference: string) => {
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

const describeTraffic = (app: AppDefinition) => {
  if (!app.networkPolicyEnabled) return 'Unrestricted. Any destination on the internet.'
  const extra = app.networkPolicyAllowCidrs.length
  if (extra === 0) return 'Approved destinations only.'
  return `Approved destinations only, plus ${extra === 1 ? '1 extra destination' : `${extra} extra destinations`}.`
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
        title='Display'
        description={`${savedDisplay.width} × ${savedDisplay.height} px${savedDisplay.dpi === undefined ? '' : ` · ${savedDisplay.dpi} dpi`}`}
      />
    )
  }

  return (
    <SettingsSection
      title='Android environment'
      description='Image and display changes apply the next time the device starts. Its data is kept.'
    >
      {canChangeBaseImage ? (
        <SettingsField
          label='Android image'
          description={
            containerImageModified
              ? 'Applies on the next start. Moving to an older Android version can stop installed apps from working.'
              : describeImage(images, containerImage)
          }
          modified={containerImageModified}
          contentClassName={wideControlClassName}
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
          title='Android image'
          description={describeImage(images, app.containerImage)}
        >
          <span className='font-mono text-xs [overflow-wrap:anywhere]'>{app.containerImage}</span>
        </SettingsItem>
      ) : null}
      {displayRow}
      <SettingsItem
        title='Outbound traffic'
        description={describeTraffic(app)}
      >
        <Button
          asChild
          variant='outline'
          size='sm'
        >
          <Link href={networkHref}>Network</Link>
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
            containerArgsLabel='Runtime arguments'
            containerArgsValue={containerArgs}
            containerArgsModified={containerArgsModified}
            onContainerArgsChange={onContainerArgsChange}
            containerArgsDescription={
              isRedroid
                ? 'Set Android GPU rendering in Administration → Android defaults.'
                : 'Optional Docker command override. Use a long-running command if the image would otherwise exit.'
            }
            containerArgsPlaceholder={isRedroid ? 'androidboot.redroid_fps=30' : 'sleep infinity'}
          />
        </SettingsBlock>
      ) : null}
    </SettingsSection>
  )
}
