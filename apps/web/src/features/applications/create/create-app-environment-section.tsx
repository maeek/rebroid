import { useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormLoadingContext } from '@/components/ui/form-loading-boundary'
import { Skeleton } from '@/components/ui/skeleton'
import { AppLifecycleFields } from '@/features/applications/components/app-lifecycle-fields'
import { DefaultTag } from '@/features/applications/components/device-form/default-tag'
import { DeviceDisplayRows } from '@/features/applications/components/device-form/device-display-rows'
import { useRuntimeImageDescription } from '@/features/applications/components/device-form/runtime-image-description'
import { RuntimeImagePicker } from '@/shared/ui/runtime-image/runtime-image-picker'
import { SettingsBlock, SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { CreateAppNetworking } from './create-app-networking'
import { CreateAppRuntimeArguments } from './create-app-runtime-arguments'
import type { CreateAppFormValues } from './create-app-form.types'
import type { AppRuntimeFieldErrors } from '../model/app-runtime-settings'
import type { EgressGatewayOptions } from '@/hooks/use-egress-gateways'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { ResourceLimitBounds } from '@/shared/contracts/system-resources'

type CreateAppEnvironmentSectionProps = {
  values: CreateAppFormValues
  defaults: Pick<CreateAppFormValues, 'containerImage' | 'redroidDisplayProfileId'>
  onChange: (patch: Partial<CreateAppFormValues>) => void
  images: PlatformImage[]
  imagesRead?: 'waiting' | 'failed'
  /** What the image boots is still being read. */
  imageUnread: boolean
  /** Which image is the default is still being read. */
  defaultsUnread: boolean
  disabled: boolean
  isRedroidRuntime: boolean
  imageIncludesGooglePlay: boolean | null
  androidVersion: string | null
  canChangeBaseImage: boolean
  canChangeContainerArgs: boolean
  canConfigureEgress: boolean
  canUseInternet: boolean
  networkSummary: string | null
  /** The gateways to choose from; the Internet route field is shown only when set. */
  egressGateways?: EgressGatewayOptions
  canManageGateways?: boolean
  destinations: string
  onDestinationsChange: (text: string) => void
  lifecycle: {
    showSession: boolean
    showResources: boolean
    resourceLimits: ResourceLimitBounds | null
    errors: AppRuntimeFieldErrors
  }
  fieldError: (field: string) => string | undefined
  visibleErrors: Record<string, string[]>
}

type EnvironmentTranslator = ReturnType<typeof useTranslations<'applications.create.environment'>>

const timeoutSummary = (t: EnvironmentTranslator, seconds: string) => {
  const value = Number(seconds)
  if (seconds.trim() === '' || !Number.isFinite(value)) return null
  if (value < 0) return t('timeout.keepsRunning')
  if (value === 0) return t('timeout.stopsImmediately')
  if (value % 60 === 0) return t('timeout.minutes', { minutes: value / 60 })
  return t('timeout.seconds', { seconds: value })
}

const resourceSummary = (t: EnvironmentTranslator, values: CreateAppFormValues) => {
  const memory = values.memoryLimitMb.trim()
  const cpu = values.cpuLimitCpus.trim()
  if (!memory && !cpu) return t('resources.defaults')
  return [
    memory ? t('resources.memory', { memory }) : t('resources.defaultMemory'),
    cpu ? t('resources.cpu', { cpu }) : t('resources.defaultCpu')
  ].join(' · ')
}

/** Image, display, networking and limits, each a row set to the platform default until changed. */
export const CreateAppEnvironmentSection = ({
  values,
  defaults,
  onChange,
  images,
  imagesRead,
  imageUnread,
  defaultsUnread,
  disabled,
  isRedroidRuntime,
  imageIncludesGooglePlay,
  androidVersion,
  canChangeBaseImage,
  canChangeContainerArgs,
  canConfigureEgress,
  canUseInternet,
  networkSummary,
  egressGateways,
  canManageGateways,
  destinations,
  onDestinationsChange,
  lifecycle,
  fieldError,
  visibleErrors
}: CreateAppEnvironmentSectionProps) => {
  const t = useTranslations('applications.create.environment')
  const describeRuntimeImage = useRuntimeImageDescription()
  const [limitsOpen, setLimitsOpen] = useState(false)
  let imageDescription: ReactNode = describeRuntimeImage(androidVersion, imageIncludesGooglePlay)
  if (imageUnread) {
    imageDescription = (
      <Skeleton
        as='span'
        className='inline-block h-3 w-48 max-w-full align-middle'
      />
    )
  } else if (imagesRead === 'failed') imageDescription = t('imagesFailed')
  const imageIsDefault = values.containerImage === defaults.containerImage
  const limitsId = useId()
  const showLimits = lifecycle.showSession || lifecycle.showResources
  const limitsHaveError = Object.values(lifecycle.errors).some(Boolean)
  const limitsExpanded = limitsOpen || limitsHaveError
  const limitsSummary = [
    lifecycle.showSession ? timeoutSummary(t, values.inactivityTimeoutSeconds) : null,
    lifecycle.showResources ? resourceSummary(t, values) : null
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      {canChangeBaseImage ? (
        <FormLoadingContext.Provider value={defaultsUnread}>
          <SettingsField
            label={
              <>
                {t('image')}
                <DefaultTag show={imageIsDefault} />
              </>
            }
            description={imageDescription}
            error={fieldError('containerImage')}
            modified={!imageIsDefault}
            wide
          >
            <RuntimeImagePicker
              images={images}
              value={values.containerImage}
              disabled={imagesRead === 'waiting'}
              onChange={value => onChange({ containerImage: value })}
            />
          </SettingsField>
        </FormLoadingContext.Provider>
      ) : (
        <SettingsItem
          title={t('image')}
          description={imageDescription}
        >
          {defaultsUnread ? (
            <Skeleton className='h-4 w-48 max-w-full' />
          ) : (
            <span className='font-mono text-xs [overflow-wrap:anywhere]'>{values.containerImage}</span>
          )}
        </SettingsItem>
      )}

      {isRedroidRuntime && canChangeContainerArgs ? (
        <DeviceDisplayRows
          values={values}
          onChange={onChange}
          disabled={disabled}
          isDefault={values.redroidDisplayProfileId === defaults.redroidDisplayProfileId}
          fieldErrors={visibleErrors}
        />
      ) : (
        <SettingsItem
          title={t('display')}
          description={isRedroidRuntime ? t('defaultDisplay') : t('displayFromImage')}
        />
      )}

      <CreateAppNetworking
        values={values}
        onChange={onChange}
        disabled={disabled}
        canConfigureEgress={canConfigureEgress}
        canUseInternet={canUseInternet}
        networkSummary={networkSummary}
        egressGateways={egressGateways}
        canManageGateways={canManageGateways}
        destinations={destinations}
        onDestinationsChange={onDestinationsChange}
        destinationsError={fieldError('networkPolicyAllowCidrs')}
        routeError={fieldError('egressGatewayId')}
      />

      {showLimits ? (
        <>
          <SettingsItem
            title={t('limits')}
            description={limitsSummary}
          >
            <Button
              type='button'
              variant='outline'
              size='sm'
              aria-expanded={limitsExpanded}
              aria-controls={limitsId}
              aria-label={limitsExpanded ? t('hideLimits') : t('changeLimits')}
              disabled={limitsHaveError && limitsExpanded}
              onClick={() => setLimitsOpen(open => !open)}
            >
              {limitsExpanded ? t('done') : t('change')}
            </Button>
          </SettingsItem>
          {/* Kept mounted while hidden: submit-time validation reads these inputs from the form. */}
          <div
            id={limitsId}
            hidden={!limitsExpanded}
            className='divide-y divide-surface-border/45'
          >
            <AppLifecycleFields
              values={values}
              disabled={disabled}
              resourceLimits={lifecycle.resourceLimits}
              showSession={lifecycle.showSession}
              showResources={lifecycle.showResources}
              onChange={onChange}
              errors={lifecycle.errors}
            />
          </div>
        </>
      ) : null}

      {canChangeContainerArgs ? (
        <SettingsBlock className='py-2'>
          <CreateAppRuntimeArguments
            values={values}
            onChange={onChange}
            isRedroidRuntime={isRedroidRuntime}
            argumentsError={fieldError('containerArgs')}
          />
        </SettingsBlock>
      ) : null}
    </SettingsSection>
  )
}
