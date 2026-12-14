import type { EgressGateway } from '@/shared/contracts/egress-gateways'

type SnippetGateway = Pick<
  EgressGateway,
  'composeService' | 'composeNetworks' | 'containerName' | 'egressNetworkName' | 'gatewayIp'
>

/**
 * The compose change that attaches the VPN container to its egress network when the container is created,
 * before its tunnel adds routes that make Docker refuse the network. It keeps the networks the service is on now,
 * in the map form Compose needs for a fixed address; `default` stands for the project network a service joins
 * when it lists none.
 */
export const egressComposeSnippet = (gateway: SnippetGateway) => {
  const service = gateway.composeService ?? gateway.containerName
  const network = gateway.egressNetworkName
  const current = gateway.composeNetworks.length ? gateway.composeNetworks.map(({ name }) => name) : ['default']
  const address = gateway.gatewayIp ? [`        ipv4_address: ${gateway.gatewayIp}`] : []
  return [
    'services:',
    `  ${service}:`,
    '    networks:',
    ...current.map(name => `      ${name}: {}`),
    `      ${network}:`,
    ...address,
    'networks:',
    `  ${network}:`,
    '    external: true',
    ''
  ].join('\n')
}
