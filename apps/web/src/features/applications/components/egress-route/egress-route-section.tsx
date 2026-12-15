'use client'

import { useId, type ReactNode } from 'react'
import { RadioGroup } from '@base-ui/react/radio-group'
import { IconRouteAltLeft, IconWorld } from '@tabler/icons-react'
import { FieldValidation } from '@/components/ui/field-validation'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { Notice } from '@/components/ui/notice'
import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import { egressRouteDown, egressRouteSummary } from '@/shared/model/network/egress-route'
import { SettingsBlock, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { NetworkEditorHeading, NetworkOptionCard, NetworkOptionDescription } from '../app-network-policy-editor-section'
import { EgressGatewayCard } from './egress-gateway-card'
import type { EgressGatewayOptions } from './egress-route-api'
import type { AndroidEgressRoute } from '@/shared/contracts/application'

type RouteMode = 'direct' | 'gateway'

const routeDescriptions: Record<RouteMode, string> = {
  direct: 'Through the server’s own internet connection.',
  gateway: 'Through a VPN container. If the gateway is down, the device has no internet.'
}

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
export const EgressRouteSection = (props: EgressRouteFieldsProps) => (
  <SettingsSection
    title='Internet route'
    description={egressRouteDescription}
  >
    <EgressRouteFields {...props} />
  </SettingsSection>
)

type EgressRouteFieldsProps = {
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
  /** Platform administrators can add and manage gateways, so the picker links to them. */
  canManageGateways?: boolean
  error?: string
  /** Titles the rows inside a shared panel, such as the create form's Networking row. */
  heading?: ReactNode
}

/** The rows of the Internet route editor, for a settings panel. */
export const EgressRouteFields = ({
  heading,
  route,
  value,
  onChange,
  editable,
  gateways,
  disabled = false,
  changed = false,
  onlyLocalDestinations = false,
  canManageGateways = false,
  error
}: EgressRouteFieldsProps) => {
  const fieldId = useId()
  if (!editable) {
    return (
      <SettingsItem
        title={
          heading ? (
            <>
              {heading}: {egressRouteSummary(route)}
            </>
          ) : (
            egressRouteSummary(route)
          )
        }
        description='You need permission to use egress gateways to change the internet route.'
      />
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

  const errorId = error ? `${fieldId}-error` : undefined
  const picker = (
    <SettingsBlock className='grid gap-3'>
      <div className='grid gap-1'>
        <label
          htmlFor={fieldId}
          className='text-sm leading-5 font-medium touch:text-base/6'
        >
          <DraftFieldLabel modified={changed}>Gateway</DraftFieldLabel>
        </label>
        <p
          id={`${fieldId}-description`}
          className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
        >
          Devices on the same gateway share its exit IP.
        </p>
      </div>
      <div>
        <EgressGatewayCard
          id={fieldId}
          value={value ?? ''}
          options={listed}
          savedGateway={route ? { id: route.gatewayId, name: route.gatewayName } : null}
          loading={gateways.loading}
          loadError={gateways.error}
          onRetry={gateways.retry}
          canManageGateways={canManageGateways}
          disabled={disabled}
          onValueChange={onChange}
          aria-describedby={[`${fieldId}-description`, errorId].filter(Boolean).join(' ')}
          aria-invalid={error ? true : undefined}
        />
        {errorId ? (
          <FieldValidation
            id={errorId}
            error={error}
          />
        ) : null}
      </div>
    </SettingsBlock>
  )

  return (
    <>
      <SettingsBlock className='grid gap-2'>
        {heading ? <NetworkEditorHeading>{heading}</NetworkEditorHeading> : null}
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
            description={routeDescriptions.direct}
          />
          <NetworkOptionCard
            value='gateway'
            icon={<IconRouteAltLeft aria-hidden />}
            title='Through an egress gateway'
            description={routeDescriptions.gateway}
          />
        </RadioGroup>
        <NetworkOptionDescription>{routeDescriptions[mode]}</NetworkOptionDescription>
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
    </>
  )
}
