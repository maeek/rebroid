import type { EgressGateway } from '@/shared/contracts/egress-gateways'

/**
 * The compose change that attaches the VPN container to its egress network when the container is created,
 * before its tunnel adds routes that make Docker refuse the network. `default` keeps the project network
 * a service joins when it lists none.
 */
export const egressComposeSnippet = (
  gateway: Pick<EgressGateway, 'composeService' | 'containerName' | 'egressNetworkName' | 'gatewayIp'>
) => {
  const service = gateway.composeService ?? gateway.containerName
  const network = gateway.egressNetworkName
  const address = gateway.gatewayIp ? [`        ipv4_address: ${gateway.gatewayIp}`] : []
  return [
    'services:',
    `  ${service}:`,
    '    networks:',
    '      default: {}',
    `      ${network}:`,
    ...address,
    'networks:',
    `  ${network}:`,
    '    external: true',
    ''
  ].join('\n')
}
