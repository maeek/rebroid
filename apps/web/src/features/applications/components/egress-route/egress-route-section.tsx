'use client'

import { RadioGroup } from '@base-ui/react/radio-group'
import { IconRouteAltLeft, IconWorld } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import { egressRouteDown, egressRouteSummary } from '@/shared/model/network/egress-route'
import { SettingsBlock, SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { NetworkOptionCard } from '../app-network-policy-editor-section'
import { EgressGatewayPicker } from './egress-gateway-picker'
import type { EgressGatewayOptions } from './egress-route-api'
import type { AndroidEgressRoute } from '@/shared/contracts/application'

type RouteMode = 'direct' | 'gateway'

// Only local addresses the server has a specific route to bypass the gateway; others it reaches through its
// default route go through the gateway too.
const egressRouteDescription =
  'How this device reaches the internet. ADB, the display and other Rebroid services always connect directly, ' +
  'and so do local addresses on networks this server is attached to.'

/**
 * Shown on the Network tab whenever the device's gateway carries no traffic, whoever is looking. `canChange` says
 * whether this person can switch the route instead of waiting for the gateway.
 */
export const EgressRouteDownNotice = ({
  route,
  canChange = false
}: {
  route: AndroidEgressRoute | null
  canChange?: boolean
}) => {
  if (!route || !egressRouteDown(route)) return null
  const state = egressGatewayStatePresentation(route.state)
  const nextStep = canChange
    ? 'To use the server’s own connection meanwhile, set the internet route to Direct and save.'
    : 'A platform administrator can check the gateway under Networking.'
  return (
    <Notice
      tone='warning'
      title={`No internet through ${route.gatewayName}`}
      description={`${state.label}. ${state.description} ${nextStep}`}
    />
  )
}

/**
 * The Internet route of a device: Direct, or through one of the egress gateways. `value` is the chosen gateway id,
 * null for Direct, or an empty string while "Through an egress gateway" waits for a choice.
 */
export const EgressRouteSection = ({
  route,
  value,
  onChange,
  editable,
  gateways,
  disabled = false,
  changed = false,
  onlyLocalDestinations = false,
  error
}: {
  /** The saved route. */
  route: AndroidEgressRoute | null
  value: string | null
  onChange: (gatewayId: string | null) => void
  /** Whether the person may change the route. Without permission the section says why instead. */
  editable: boolean
  gateways: EgressGatewayOptions
  disabled?: boolean
  /** The draft differs from the saved route. */
  changed?: boolean
  /** Approved destinations only, all of them local: the gateway would carry nothing. */
  onlyLocalDestinations?: boolean
  error?: string
}) => {
  if (!editable) {
    return (
      <SettingsSection
        title='Internet route'
        description={egressRouteDescription}
      >
        <SettingsItem
          title={egressRouteSummary(route)}
          description='You need permission to use egress gateways to change the internet route.'
        />
      </SettingsSection>
    )
  }

  const mode: RouteMode = value === null ? 'direct' : 'gateway'
  const options = gateways.options
  // A saved gateway stays listed while the options load or if they could not be read.
  const listed =
    route && !options.some(option => option.id === route.gatewayId)
      ? [{ id: route.gatewayId, name: route.gatewayName, state: route.state }, ...options]
      : options

  const chooseMode = (next: RouteMode) => {
    if (next === 'direct') return onChange(null)
    const preferred = route?.gatewayId ?? options.find(option => option.state === 'connected')?.id ?? options[0]?.id
    onChange(preferred ?? '')
  }

  let picker = (
    <SettingsField
      label='Gateway'
      description='Devices on the same gateway share its exit IP.'
      error={error}
      modified={changed}
      wide
    >
      <EgressGatewayPicker
        value={value || null}
        options={listed}
        disabled={disabled}
        onValueChange={gatewayId => onChange(gatewayId ?? '')}
      />
    </SettingsField>
  )
  if (gateways.loading && listed.length === 0) {
    picker = (
      <SettingsBlock>
        <Skeleton className='h-9 w-full max-w-md' />
      </SettingsBlock>
    )
  } else if (gateways.error && listed.length === 0) {
    picker = (
      <SettingsBlock>
        <Notice
          tone='danger'
          title='Could not load egress gateways'
          description={gateways.error}
          actions={
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={gateways.retry}
            >
              Retry
            </Button>
          }
        />
      </SettingsBlock>
    )
  } else if (listed.length === 0) {
    picker = (
      <SettingsItem
        title='No egress gateways yet'
        description='Ask a platform administrator to add one under Networking.'
      />
    )
  }

  return (
    <SettingsSection
      title='Internet route'
      description={egressRouteDescription}
    >
      <SettingsBlock>
        <RadioGroup
          aria-label='Internet route'
          value={mode}
          disabled={disabled}
          onValueChange={(next: RouteMode) => chooseMode(next)}
          className='grid gap-2 @min-[40rem]/settings-panel:grid-cols-2'
        >
          <NetworkOptionCard
            value='direct'
            icon={<IconWorld aria-hidden />}
            title='Direct'
            description='Through the server’s own internet connection.'
          />
          <NetworkOptionCard
            value='gateway'
            icon={<IconRouteAltLeft aria-hidden />}
            title='Through an egress gateway'
            description='Through a VPN container. If the gateway is down, the device has no internet.'
          />
        </RadioGroup>
      </SettingsBlock>
      {mode === 'gateway' ? picker : null}
      {mode === 'gateway' && onlyLocalDestinations ? (
        <SettingsBlock>
          <Notice
            title='The gateway carries no traffic'
            description='This device may reach only approved local addresses, and those always connect directly. For traffic to use the gateway, choose Internet only or Unrestricted under Network access, or approve an internet destination.'
          />
        </SettingsBlock>
      ) : null}
      {changed ? (
        <SettingsBlock>
          <Notice
            title='Open connections drop when you switch'
            description='The new route applies as soon as you save, without a restart. Apps reconnect on their own.'
          />
        </SettingsBlock>
      ) : null}
    </SettingsSection>
  )
}
