'use client'

import { useId, type ReactNode } from 'react'
import { IconRouteAltLeft, IconWorld } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { FieldValidation } from '@/components/ui/field-validation'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { SettingsBlock, SettingsItem } from '@/shared/ui/settings/settings-layout'
import { EgressGatewayCard } from './egress-gateway-card'
import { NetworkEditorHeading } from './network-access-editor'
import { useEgressGatewayText } from './use-egress-gateway-text'
import type { EgressGatewayOptions } from '@/hooks/use-egress-gateways'
import type { AndroidEgressRoute } from '@/shared/contracts/application'

type RouteMode = 'direct' | 'gateway'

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

export type EgressRouteFieldsProps = {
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
  /** Platform administrators can add and manage gateways, so the picker links to them. */
  canManageGateways?: boolean
  error?: string
  /** Titles the rows inside a shared panel, such as the create form's Networking row. */
  heading?: ReactNode
  /** Rows after the choice, such as what a change does. */
  children?: ReactNode
}

/**
 * The rows of the Internet route editor, for a settings panel: the server's own connection, or one of the egress
 * gateways. `value` is the chosen gateway id, null for the server's connection, or an empty string while "Through an
 * egress gateway" waits for a choice.
 */
export const EgressRouteFields = ({
  heading,
  route,
  value,
  onChange,
  editable,
  gateways,
  disabled = false,
  changed = false,
  canManageGateways = false,
  error,
  children
}: EgressRouteFieldsProps) => {
  const t = useTranslations('sharedUi.egressRoute')
  const text = useEgressGatewayText()
  const fieldId = useId()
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
        <ChoiceTiles<RouteMode>
          label={t('title')}
          value={mode}
          disabled={disabled}
          onValueChange={chooseMode}
          className='@min-[40rem]/settings-panel:grid-cols-2'
          options={[
            { value: 'direct', title: text.direct, detail: t('mode.directDescription'), leading: <IconWorld /> },
            {
              value: 'gateway',
              title: t('mode.gateway'),
              detail: t('mode.gatewayDescription'),
              leading: <IconRouteAltLeft />
            }
          ]}
        />
      </SettingsBlock>
      {mode === 'gateway' ? picker : null}
      {children}
    </>
  )
}
