import { useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Textarea } from '@/components/ui/textarea'
import { AppLifecycleFields } from '@/features/applications/components/app-lifecycle-fields'
import { DefaultTag } from '@/features/applications/components/device-form/default-tag'
import { DeviceDisplayRows } from '@/features/applications/components/device-form/device-display-rows'
import { runtimeImageDescription } from '@/features/applications/components/device-form/runtime-image-description'
import { EgressGatewayPicker } from '@/features/applications/components/egress-route/egress-gateway-picker'
import {
  outboundAccessMode,
  outboundAccessPolicy,
  type OutboundAccessMode
} from '@/shared/model/network/outbound-policy'
import { RuntimeImagePicker } from '@/shared/ui/runtime-image/runtime-image-picker'
import { SettingsBlock, SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { CreateAppRuntimeArguments } from './create-app-runtime-arguments'
import type { CreateAppFormValues } from './create-app-form.types'
import type { AppRuntimeFieldErrors } from '../model/app-runtime-settings'
import type { EgressGatewayOptions } from '@/features/applications/components/egress-route/egress-route-api'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { ResourceLimitBounds } from '@/shared/contracts/system-resources'

type CreateAppEnvironmentSectionProps = {
  values: CreateAppFormValues
  defaults: Pick<CreateAppFormValues, 'containerImage' | 'redroidDisplayProfileId'>
  onChange: (patch: Partial<CreateAppFormValues>) => void
  images: PlatformImage[]
  disabled: boolean
  isRedroidRuntime: boolean
  imageIncludesGooglePlay: boolean | null
  androidVersion: string | null
  canChangeBaseImage: boolean
  canChangeContainerArgs: boolean
  canConfigureEgress: boolean
  canUseInternet: boolean
  networkSummary: string
  /** The gateways to choose from; the Internet route field is shown only when set. */
  egressGateways?: EgressGatewayOptions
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

const trafficOptions = [
  { value: 'approved', label: 'Approved only' },
  { value: 'internet', label: 'Internet only' },
  { value: 'unrestricted', label: 'Unrestricted' }
] as const

const trafficDescriptions: Record<OutboundAccessMode, string> = {
  approved: 'Only destinations an administrator approved.',
  internet: 'Any destination on the internet. Your local network stays blocked.',
  unrestricted: 'Any destination, including your local network.'
}

const destinationsDescriptions: Record<OutboundAccessMode, string> = {
  approved: 'Optional. IPv4 addresses or CIDR ranges, one per line or separated by commas.',
  internet:
    'Optional. Local IPv4 addresses or CIDR ranges this device may still reach, one per line or separated by commas.',
  unrestricted: ''
}

const destinationCount = (text: string) => {
  const count = text.split(/[\s,]+/).filter(Boolean).length
  if (count === 0) return 'None. Rebroid already allows its own services.'
  return count === 1 ? '1 destination' : `${count} destinations`
}

const timeoutSummary = (seconds: string) => {
  const value = Number(seconds)
  if (seconds.trim() === '' || !Number.isFinite(value)) return null
  if (value < 0) return 'Keeps running when idle'
  if (value === 0) return 'Stops as soon as it is idle'
  if (value % 60 === 0) return `Stops after ${value / 60} min idle`
  return `Stops after ${value} s idle`
}

const resourceSummary = (values: CreateAppFormValues) => {
  const memory = values.memoryLimitMb.trim()
  const cpu = values.cpuLimitCpus.trim()
  if (!memory && !cpu) return 'Default RAM and CPU limits'
  return [memory ? `${memory} MB RAM` : 'Default RAM', cpu ? `${cpu} CPU` : 'default CPU'].join(' · ')
}

// One description while the gateways load and after, so the form keeps its shape.
const egressRouteFieldDescription = (gateways: EgressGatewayOptions) =>
  gateways.error
    ? `${gateways.error} The device starts Direct.`
    : 'Direct uses the server’s own connection. A gateway sends internet traffic through a VPN container.'

/** Image, display, outbound traffic and limits, each a row set to the platform default until changed. */
export const CreateAppEnvironmentSection = ({
  values,
  defaults,
  onChange,
  images,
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
  destinations,
  onDestinationsChange,
  lifecycle,
  fieldError,
  visibleErrors
}: CreateAppEnvironmentSectionProps) => {
  const [limitsOpen, setLimitsOpen] = useState(false)
  const [destinationsOpen, setDestinationsOpen] = useState(false)
  const focusDestinations = useRef(false)
  const destinationsError = fieldError('networkPolicyAllowCidrs')
  const destinationsExpanded = destinationsOpen || destinations.trim() !== '' || Boolean(destinationsError)
  const egressDestinationsEditable = canConfigureEgress && values.networkPolicyEnabled
  const trafficMode = outboundAccessMode({
    enabled: values.networkPolicyEnabled,
    allowInternet: values.networkPolicyAllowInternet
  })
  const imageIsDefault = values.containerImage === defaults.containerImage
  const limitsId = useId()
  const showLimits = lifecycle.showSession || lifecycle.showResources
  const limitsHaveError = Object.values(lifecycle.errors).some(Boolean)
  const limitsExpanded = limitsOpen || limitsHaveError
  const limitsSummary = [
    lifecycle.showSession ? timeoutSummary(values.inactivityTimeoutSeconds) : null,
    lifecycle.showResources ? resourceSummary(values) : null
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <SettingsSection
      title='Android environment'
      description='Set to the platform defaults. Change only what this device needs.'
    >
      {canChangeBaseImage ? (
        <SettingsField
          label={
            <>
              Android image
              <DefaultTag show={imageIsDefault} />
            </>
          }
          description={runtimeImageDescription(androidVersion, imageIncludesGooglePlay)}
          error={fieldError('containerImage')}
          modified={!imageIsDefault}
          wide
        >
          <RuntimeImagePicker
            images={images}
            value={values.containerImage}
            onChange={value => onChange({ containerImage: value })}
          />
        </SettingsField>
      ) : (
        <SettingsItem
          title='Android image'
          description={runtimeImageDescription(androidVersion, imageIncludesGooglePlay)}
        >
          <span className='font-mono text-xs [overflow-wrap:anywhere]'>{values.containerImage}</span>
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
          title='Display'
          description={isRedroidRuntime ? 'Uses the default display.' : 'Set by the image.'}
        />
      )}

      {canConfigureEgress && canUseInternet ? (
        <SettingsField
          label={
            <>
              Outbound traffic
              <DefaultTag show={trafficMode === 'approved'} />
            </>
          }
          description={trafficDescriptions[trafficMode]}
          error={fieldError('networkPolicyEnabled') ?? fieldError('networkPolicyAllowInternet')}
          modified={trafficMode !== 'approved'}
        >
          <SegmentedControl
            aria-label='Outbound traffic'
            value={trafficMode}
            options={trafficOptions}
            disabled={disabled}
            onValueChange={value => onChange(outboundAccessPolicy(value))}
          />
        </SettingsField>
      ) : (
        <SettingsItem
          title='Outbound traffic'
          description={networkSummary}
        />
      )}
      {egressDestinationsEditable && destinationsExpanded ? (
        <SettingsField
          label='Additional IPv4 destinations'
          description={destinationsDescriptions[trafficMode]}
          error={destinationsError}
          wide
        >
          <Textarea
            className='font-mono'
            rows={3}
            spellCheck={false}
            autoCapitalize='none'
            placeholder='10.20.0.0/16'
            value={destinations}
            disabled={disabled}
            ref={element => {
              // Opened from the Add button, so the person can type straight away.
              if (element && focusDestinations.current) element.focus()
              focusDestinations.current = false
            }}
            onChange={event => onDestinationsChange(event.target.value)}
          />
        </SettingsField>
      ) : null}
      {egressDestinationsEditable && !destinationsExpanded ? (
        <SettingsItem
          title='Additional destinations'
          description={destinationCount(destinations)}
        >
          <Button
            type='button'
            variant='outline'
            size='sm'
            aria-label='Add IPv4 destinations'
            disabled={disabled}
            onClick={() => {
              focusDestinations.current = true
              setDestinationsOpen(true)
            }}
          >
            Add
          </Button>
        </SettingsItem>
      ) : null}

      {egressGateways ? (
        <SettingsField
          label={
            <>
              Internet route
              <DefaultTag show={values.egressGatewayId === null} />
            </>
          }
          description={egressRouteFieldDescription(egressGateways)}
          error={fieldError('egressGatewayId')}
          modified={values.egressGatewayId !== null}
        >
          <EgressGatewayPicker
            value={values.egressGatewayId}
            options={egressGateways.options}
            includeDirect
            disabled={disabled}
            onValueChange={egressGatewayId => onChange({ egressGatewayId })}
          />
        </SettingsField>
      ) : null}

      {showLimits ? (
        <>
          <SettingsItem
            title='Lifecycle and resources'
            description={limitsSummary}
          >
            <Button
              type='button'
              variant='outline'
              size='sm'
              aria-expanded={limitsExpanded}
              aria-controls={limitsId}
              aria-label={limitsExpanded ? 'Hide lifecycle and resources' : 'Change lifecycle and resources'}
              disabled={limitsHaveError && limitsExpanded}
              onClick={() => setLimitsOpen(open => !open)}
            >
              {limitsExpanded ? 'Done' : 'Change'}
            </Button>
          </SettingsItem>
          {/* Kept mounted while hidden: submit-time validation reads these inputs from the form. */}
          <SettingsBlock
            hidden={!limitsExpanded}
            className='max-w-3xl'
          >
            <div id={limitsId}>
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
          </SettingsBlock>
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
