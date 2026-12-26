import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import { useEgressRouteLabels } from './use-egress-route-labels'
import type { EgressGatewayState } from '@/shared/contracts/egress-gateways'

/** Gateway states and routes in the active language, with the shared tone and traffic flags. */
export const useEgressGatewayText = () => {
  const { direct, routeSummary, state, stateDescription } = useEgressRouteLabels()
  return {
    direct,
    routeSummary,
    state: (value: EgressGatewayState) => ({
      ...egressGatewayStatePresentation(value),
      label: state(value),
      description: stateDescription(value)
    })
  }
}
