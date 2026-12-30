'use client'

import { useTranslations } from 'next-intl'
import { Hint } from '@/components/ui/hint'
import { Notice } from '@/components/ui/notice'
import { egressRouteDown } from '@/shared/model/network/egress-route'
import { EgressRouteFields, type EgressRouteFieldsProps } from '@/shared/ui/network/egress-route-editor'
import { useEgressGatewayText } from '@/shared/ui/network/use-egress-gateway-text'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { AndroidEgressRoute } from '@/shared/contracts/application'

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

type AppEgressRouteProps = Omit<EgressRouteFieldsProps, 'children'> & {
  /** Approved destinations only, all of them local: the gateway would carry nothing. */
  onlyLocalDestinations?: boolean
}

/** The Internet route of a device: Direct, or through one of the egress gateways. */
export const EgressRouteSection = (props: AppEgressRouteProps) => {
  const t = useTranslations('applications.components.egressRoute')
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      <AppEgressRouteFields {...props} />
    </SettingsSection>
  )
}

/** The shared route editor with what a device adds: when the gateway carries nothing, and what a switch does. */
export const AppEgressRouteFields = ({ onlyLocalDestinations = false, ...props }: AppEgressRouteProps) => {
  const t = useTranslations('applications.components.egressRoute')
  return (
    <EgressRouteFields {...props}>
      {props.value !== null && onlyLocalDestinations ? (
        <SettingsBlock>
          <Hint
            live
            title={t('noTraffic.title')}
          >
            {t('noTraffic.description')}
          </Hint>
        </SettingsBlock>
      ) : null}
      {props.changed ? (
        <SettingsBlock>
          <Hint
            live
            title={t('switching.title')}
          >
            {t('switching.description')}
          </Hint>
        </SettingsBlock>
      ) : null}
    </EgressRouteFields>
  )
}
