import { useTranslations } from 'next-intl'
import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import type { AndroidEgressRoute } from '@/shared/contracts/application'
import type { EgressGatewayState } from '@/shared/contracts/egress-gateways'

/** Gateway states and routes in the active language, with the shared tone and traffic flags. */
export const useEgressGatewayText = () => {
  const t = useTranslations('applications.components.egressRoute')
  const state = (value: EgressGatewayState) => ({
    ...egressGatewayStatePresentation(value),
    label: t(`state.${value}.label`),
    description: t(`state.${value}.description`)
  })
  return {
    state,
    /** "Sweden VPN · Connected", or "Direct" for a device that uses the server's own connection. */
    routeSummary: (route: AndroidEgressRoute | null) =>
      route ? t('summary', { name: route.gatewayName, state: state(route.state).label }) : t('direct')
  }
}
