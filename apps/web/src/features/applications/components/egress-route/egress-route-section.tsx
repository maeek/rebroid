'use client'

import { useId, type ReactNode } from 'react'
import { RadioGroup } from '@base-ui/react/radio-group'
import { IconRoute, IconRouteAltLeft, IconWorld } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { FieldValidation } from '@/components/ui/field-validation'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { Notice } from '@/components/ui/notice'
import { egressRouteDown } from '@/shared/model/network/egress-route'
import { SettingsBlock, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { NetworkEditorHeading, NetworkOptionCard, NetworkOptionDescription } from '../app-network-policy-editor-section'
import { EgressGatewayCard } from './egress-gateway-card'
import { useEgressGatewayText } from './use-egress-gateway-text'
import type { EgressGatewayOptions } from './egress-route-api'
import type { AndroidEgressRoute } from '@/shared/contracts/application'

type RouteMode = 'direct' | 'gateway'

// The section description notes that only local addresses the server has a specific route to bypass the gateway;
// others it reaches through its default route go through the gateway too.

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
  const t = useTranslations('applications.components.egressRoute.down')
  const text = useEgressGatewayText()
  if (!route || !egressRouteDown(route)) return null
  const state = text.state(route.state)
  return (
    <Notice
      tone='warning'
      title={t('title', { name: route.gatewayName })}
      description={t('description', {
        state: state.label,
        detail: state.description,
        nextStep: canChange ? t('nextStepChange') : t('nextStepAdmin')
      })}
    />
  )
}

/**
 * A saved gateway stays listed while the options load or if they could not be read, and shows this device's route
 * state, which can differ from the gateway's own state when the tunnel is down.
 */
const listedGateways = <Option extends { id: string; name: string; state: string }>(
  options: readonly Option[],
  route: { gatewayId: string; gatewayName: string; state: Option['state'] } | null | undefined
): Option[] => {
  if (!route) return [...options]
  if (!options.some(option => option.id === route.gatewayId))
    return [{ id: route.gatewayId, name: route.gatewayName, state: route.state } as Option, ...options]
  return options.map(option => (option.id === route.gatewayId ? { ...option, state: route.state } : option))
}

/**
 * The Internet route of a device: Direct, or through one of the egress gateways. `value` is the chosen gateway id,
 * null for Direct, or an empty string while "Through an egress gateway" waits for a choice.
 */
export const EgressRouteSection = (props: EgressRouteFieldsProps) => {
  const t = useTranslations('applications.components.egressRoute')
  return (
    <SettingsSection
      icon={<IconRoute />}
      title={t('title')}
      description={t('description')}
    >
      <EgressRouteFields {...props} />
    </SettingsSection>
  )
}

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
  const t = useTranslations('applications.components.egressRoute')
  const text = useEgressGatewayText()
  const fieldId = useId()
  const routeDescriptions: Record<RouteMode, string> = {
    direct: t('mode.directDescription'),
    gateway: t('mode.gatewayDescription')
  }
  if (!editable) {
    return (
      <SettingsItem
        title={
          heading ? (
            <>
              {heading}
              {t('headingSeparator')}
              {text.routeSummary(route)}
            </>
          ) : (
            text.routeSummary(route)
          )
        }
        description={t('noPermission')}
      />
    )
  }

  const mode: RouteMode = value === null ? 'direct' : 'gateway'
  const options = gateways.options
  const listed = listedGateways(options, route)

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
          <DraftFieldLabel modified={changed}>{t('gateway')}</DraftFieldLabel>
        </label>
        <p
          id={`${fieldId}-description`}
          className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
        >
          {t('gatewayDescription')}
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
          aria-label={t('title')}
          value={mode}
          disabled={disabled}
          onValueChange={(next: RouteMode) => chooseMode(next)}
          className='grid gap-2 @min-[40rem]/settings-panel:grid-cols-2'
        >
          <NetworkOptionCard
            value='direct'
            icon={<IconWorld aria-hidden />}
            title={t('direct')}
            description={routeDescriptions.direct}
          />
          <NetworkOptionCard
            value='gateway'
            icon={<IconRouteAltLeft aria-hidden />}
            title={t('mode.gateway')}
            description={routeDescriptions.gateway}
          />
        </RadioGroup>
        <NetworkOptionDescription>{routeDescriptions[mode]}</NetworkOptionDescription>
      </SettingsBlock>
      {mode === 'gateway' ? picker : null}
      {mode === 'gateway' && onlyLocalDestinations ? (
        <SettingsBlock>
          <Notice
            title={t('noTraffic.title')}
            description={t('noTraffic.description')}
          />
        </SettingsBlock>
      ) : null}
      {changed ? (
        <SettingsBlock>
          <Notice
            title={t('switching.title')}
            description={t('switching.description')}
          />
        </SettingsBlock>
      ) : null}
    </>
  )
}
