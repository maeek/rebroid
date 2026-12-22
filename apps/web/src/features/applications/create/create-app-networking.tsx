import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { AppNetworkPolicyEditorFields } from '@/features/applications/components/app-network-policy-editor-section'
import { EgressRouteFields } from '@/features/applications/components/egress-route/egress-route-section'
import { outboundDestinationEntries } from '@/features/applications/components/outbound-destinations'
import { reachesOnlyLocalAddresses } from '@/shared/model/network/egress-route'
import { outboundAccessMode, outboundAccessPolicy } from '@/shared/model/network/outbound-policy'
import { SettingsItem } from '@/shared/ui/settings/settings-layout'
import type { CreateAppFormValues } from './create-app-form.types'
import type { EgressGatewayOptions } from '@/features/applications/components/egress-route/egress-route-api'

/**
 * Network access and the internet route as one row that summarizes them; Change opens the same editors as the
 * device's Network tab.
 */
export const CreateAppNetworking = ({
  values,
  onChange,
  disabled,
  canConfigureEgress,
  canUseInternet,
  networkSummary,
  egressGateways,
  canManageGateways = false,
  destinations,
  onDestinationsChange,
  destinationsError,
  routeError
}: {
  values: CreateAppFormValues
  onChange: (patch: Partial<CreateAppFormValues>) => void
  disabled: boolean
  canConfigureEgress: boolean
  canUseInternet: boolean
  /** The limit on the device when this person cannot change network access; null when there is none. */
  networkSummary: string | null
  /** The gateways to choose from; the internet route is shown only when set. */
  egressGateways?: EgressGatewayOptions
  canManageGateways?: boolean
  destinations: string
  onDestinationsChange: (text: string) => void
  destinationsError?: string
  routeError?: string
}) => {
  const t = useTranslations('applications.create.networking')
  const [open, setOpen] = useState(false)
  const mode = outboundAccessMode({
    enabled: values.networkPolicyEnabled,
    allowInternet: values.networkPolicyAllowInternet
  })
  const entries = outboundDestinationEntries(destinations)
  const hasError = Boolean(destinationsError || routeError)
  const expanded = open || hasError
  const gatewayName = egressGateways?.options.find(option => option.id === values.egressGatewayId)?.name
  let route: string | null = null
  if (egressGateways && values.egressGatewayId === null) route = t('direct')
  else if (egressGateways && !values.egressGatewayId) route = t('chooseGateway')
  else if (egressGateways) route = gatewayName ?? t('egressGateway')
  const summary = [
    canConfigureEgress ? t(`access.${mode}`) : networkSummary,
    canConfigureEgress && mode !== 'unrestricted' && entries.length
      ? t('destinations', { count: entries.length })
      : null,
    route ? t('route', { route }) : null
  ]
    .filter(Boolean)
    .join(' · ')
  const changeable = canConfigureEgress || egressGateways !== undefined
  // With no firewall every device has full access, so there is neither a choice nor a limit to show.
  if (!changeable && networkSummary === null) return null

  return (
    <>
      <SettingsItem
        title={t('title')}
        description={summary}
      >
        {changeable ? (
          <Button
            type='button'
            variant='outline'
            size='sm'
            aria-expanded={expanded}
            aria-label={expanded ? t('hide') : t('change')}
            disabled={hasError && expanded}
            onClick={() => setOpen(current => !current)}
          >
            {expanded ? t('done') : t('changeButton')}
          </Button>
        ) : null}
      </SettingsItem>
      {/* Fragments, so each editor row joins the panel's dividers. */}
      {expanded ? (
        <>
          {canConfigureEgress ? (
            <AppNetworkPolicyEditorFields
              heading={t('networkAccess')}
              mode={mode}
              onModeChange={next => onChange(outboundAccessPolicy(next))}
              destinations={destinations}
              onDestinationsChange={onDestinationsChange}
              destinationsError={destinationsError}
              canUseInternet={canUseInternet}
              disabled={disabled}
            />
          ) : null}
          {egressGateways ? (
            <EgressRouteFields
              heading={t('internetRoute')}
              route={null}
              value={values.egressGatewayId}
              onChange={egressGatewayId => onChange({ egressGatewayId })}
              editable
              gateways={egressGateways}
              canManageGateways={canManageGateways}
              disabled={disabled}
              onlyLocalDestinations={mode === 'approved' && reachesOnlyLocalAddresses(entries)}
              error={routeError}
            />
          ) : null}
        </>
      ) : null}
    </>
  )
}
