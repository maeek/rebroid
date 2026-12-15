import { useTranslations } from 'next-intl'
import type { AndroidEgressRoute } from '@/shared/contracts/application'
import type { EgressGatewayState } from '@/shared/contracts/egress-gateways'

/**
 * Gateway states, gateway options and device routes in the active language. Gateway names are shown as entered.
 * Use these instead of the English `egressGatewayStatePresentation` labels and `egress-route` summaries.
 */
export const useEgressRouteLabels = () => {
  const t = useTranslations('sharedModel.egressGateway')
  const state = (value: EgressGatewayState) => t(`state.${value}`)
  const option = ({ name, state: value }: { name: string; state: EgressGatewayState }) =>
    t('option', { name, state: state(value) })
  return {
    direct: t('direct'),
    state,
    stateDescription: (value: EgressGatewayState) => t(`stateDescription.${value}`),
    option,
    routeSummary: (route: AndroidEgressRoute | null) =>
      route ? option({ name: route.gatewayName, state: route.state }) : t('direct')
  }
}
