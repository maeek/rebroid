'use client'

import { useTranslations } from 'next-intl'
import { IpRangeListFixedItem } from '@/shared/ui/network/ip-range-list'
import { NetworkAccessFields, type NetworkAccessFieldsProps } from '@/shared/ui/network/network-access-editor'
import { SettingsSection } from '@/shared/ui/settings/settings-layout'
import {
  addOutboundDestinations,
  outboundDestinationEntries,
  outboundDestinationError,
  replaceOutboundDestinations
} from './outbound-destinations'

type AppNetworkPolicyEditorProps = Pick<NetworkAccessFieldsProps, 'disabled' | 'heading' | 'mode' | 'onModeChange'> & {
  destinations: string
  onDestinationsChange: (text: string) => void
  canUseInternet: boolean
  destinationsError?: string
}

export const AppNetworkPolicyEditorSection = (props: AppNetworkPolicyEditorProps) => {
  const t = useTranslations('applications.components.networkPolicy')
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      <AppNetworkPolicyEditorFields {...props} />
    </SettingsSection>
  )
}

/** The shared network access editor with what a device adds: Rebroid's own services stay reachable. */
export const AppNetworkPolicyEditorFields = ({
  destinations,
  onDestinationsChange,
  canUseInternet,
  destinationsError,
  ...props
}: AppNetworkPolicyEditorProps) => {
  const t = useTranslations('applications.components.networkPolicy')
  const tDestinations = useTranslations('applications.components.outboundDestinations')
  return (
    <NetworkAccessFields
      {...props}
      destinations={outboundDestinationEntries(destinations)}
      onDestinationsChange={next => onDestinationsChange(next.join('\n'))}
      canUseInternet={canUseInternet}
      error={destinationsError}
      rules={{
        add: (current, input) => addOutboundDestinations(current, input, canUseInternet, tDestinations),
        check: entry => outboundDestinationError(entry, tDestinations),
        replace: entries => replaceOutboundDestinations(entries, canUseInternet, tDestinations)
      }}
      approvedDescription={t('approvedDescription')}
      entryDescription={{ approved: t('entryDescription.approved'), internet: t('entryDescription.internet') }}
      alwaysAllowed={
        <IpRangeListFixedItem
          title={t('rebroidServices')}
          description={t('rebroidServicesDescription')}
        />
      }
    />
  )
}
