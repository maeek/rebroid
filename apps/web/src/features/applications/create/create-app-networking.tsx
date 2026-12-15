import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { AppNetworkPolicyEditorFields } from '@/features/applications/components/app-network-policy-editor-section'
import { EgressRouteFields } from '@/features/applications/components/egress-route/egress-route-section'
import { outboundDestinationEntries } from '@/features/applications/components/outbound-destinations'
import { directRouteLabel, reachesOnlyLocalAddresses } from '@/shared/model/network/egress-route'
import {
  approvedDestinationsLabel,
  internetOnlyLabel,
  outboundAccessMode,
  outboundAccessPolicy,
  unrestrictedAccessLabel,
  type OutboundAccessMode
} from '@/shared/model/network/outbound-policy'
import { SettingsItem } from '@/shared/ui/settings/settings-layout'
import type { CreateAppFormValues } from './create-app-form.types'
import type { EgressGatewayOptions } from '@/features/applications/components/egress-route/egress-route-api'

const accessLabels: Record<OutboundAccessMode, string> = {
  approved: approvedDestinationsLabel,
  internet: internetOnlyLabel,
  unrestricted: unrestrictedAccessLabel
}

const destinationCount = (count: number) => (count === 1 ? '1 destination' : `${count} destinations`)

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
  /** What the device gets when this person cannot change network access. */
  networkSummary: string
  /** The gateways to choose from; the internet route is shown only when set. */
  egressGateways?: EgressGatewayOptions
  canManageGateways?: boolean
  destinations: string
  onDestinationsChange: (text: string) => void
  destinationsError?: string
  routeError?: string
}) => {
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
  if (egressGateways && values.egressGatewayId === null) route = directRouteLabel
  else if (egressGateways && !values.egressGatewayId) route = 'Choose a gateway'
  else if (egressGateways) route = gatewayName ?? 'Egress gateway'
  const summary = [
    canConfigureEgress ? accessLabels[mode] : networkSummary,
    canConfigureEgress && mode !== 'unrestricted' && entries.length ? destinationCount(entries.length) : null,
    route ? `Route: ${route}` : null
  ]
    .filter(Boolean)
    .join(' · ')
  const changeable = canConfigureEgress || egressGateways !== undefined

  return (
    <>
      <SettingsItem
        title='Networking'
        description={summary}
      >
        {changeable ? (
          <Button
            type='button'
            variant='outline'
            size='sm'
            aria-expanded={expanded}
            aria-label={expanded ? 'Hide networking' : 'Change networking'}
            disabled={hasError && expanded}
            onClick={() => setOpen(current => !current)}
          >
            {expanded ? 'Done' : 'Change'}
          </Button>
        ) : null}
      </SettingsItem>
      {/* Fragments, so each editor row joins the panel's dividers. */}
      {expanded ? (
        <>
          {canConfigureEgress ? (
            <AppNetworkPolicyEditorFields
              heading='Network access'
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
              heading='Internet route'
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
