import type { EgressGateway, EgressGatewayExitIpTest, EgressGatewayList } from '@/shared/contracts/egress-gateways'

const isListed = (list: EgressGatewayList, id: string) => list.gateways.some(item => item.id === id)

/** Adds a gateway the user just created, or replaces it if a refresh already listed it. */
export const addGateway = (list: EgressGatewayList, gateway: EgressGateway): EgressGatewayList =>
  isListed(list, gateway.id) ? updateListedGateway(list, gateway) : { ...list, gateways: [...list.gateways, gateway] }

/** The list the server answered, with the gateways that were created while it was still on its way. */
export const withCreated = (list: EgressGatewayList, created: readonly EgressGateway[]): EgressGatewayList => ({
  ...list,
  gateways: [...list.gateways, ...created.filter(gateway => !isListed(list, gateway.id))]
})

/**
 * Replaces a listed gateway with the server's newer copy. A gateway deleted or dropped by a refresh while the request
 * ran stays gone: a late result must not bring it back with stale data.
 */
export const updateListedGateway = (list: EgressGatewayList, gateway: EgressGateway): EgressGatewayList =>
  isListed(list, gateway.id)
    ? { ...list, gateways: list.gateways.map(item => (item.id === gateway.id ? gateway : item)) }
    : list

/** Records a finished exit-IP test on the gateway as it is listed now, if it is still listed. */
export const withExitIpTest = (
  list: EgressGatewayList,
  id: string,
  { exitIp, country, testedAt }: EgressGatewayExitIpTest
): EgressGatewayList => {
  const current = list.gateways.find(item => item.id === id)
  if (!current) return list
  return updateListedGateway(list, {
    ...current,
    lastExitIp: exitIp,
    lastExitCountry: country,
    lastTestedAt: testedAt
  })
}

export const withoutGateways = (list: EgressGatewayList, ids: ReadonlySet<string>): EgressGatewayList =>
  list.gateways.some(item => ids.has(item.id))
    ? { ...list, gateways: list.gateways.filter(item => !ids.has(item.id)) }
    : list
