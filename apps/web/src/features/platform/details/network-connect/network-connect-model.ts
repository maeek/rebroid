import {
  fixedAddressProblem,
  maxNetworkAliases,
  networkAliasPattern,
  type FixedAddressProblem,
  type IpVersion
} from '@rebroid/core/contracts/docker-values'
import { noNetworking } from '../network-topology/network-topology-model'
import { isOrdinaryContainer } from '../runtime-container-detail/container-detail-utils'
import type { NetworkCandidateContainer, PlatformNetwork } from '@/shared/contracts/platform'

/**
 * What the forms offer when a container joins a network. The host decides with the same rules (`network-connect.ts` of
 * the engine adapter); this only keeps out what it would refuse.
 */

/** Whether a container may join the network: not one that Rebroid or Swarm looks after, nor `host` and `none`. */
export const isJoinableNetwork = ({ managed, driver, ingress, scope, attachable }: PlatformNetwork) =>
  !managed && !ingress && driver !== 'host' && !noNetworking({ driver }) && (scope !== 'swarm' || attachable)

/** Docker's own `bridge`. It gives no fixed addresses, and containers on it do not find each other by name. */
export const isDefaultBridge = ({ name }: Pick<PlatformNetwork, 'name'>) => name === 'bridge'

const isSettled = ({ state }: { state: string }) => state !== 'removing' && state !== 'dead'

/** Whether somebody may change the networks of the container: it belongs to no machine and is not Rebroid's own. */
export const isConnectable = (
  container: Pick<NetworkCandidateContainer, 'managed' | 'applicationId' | 'state'> & { ownService?: boolean }
) => isOrdinaryContainer(container) && isSettled(container)

const isApart = (
  network: Pick<PlatformNetwork, 'name' | 'containers'>,
  container: Pick<NetworkCandidateContainer, 'id' | 'networks'>
) => !container.networks.includes(network.name) && !network.containers.includes(container.id)

/** The networks the container could join and is not in yet, by name. */
export const networksFor = (
  container: Pick<NetworkCandidateContainer, 'id' | 'networks'>,
  networks: readonly PlatformNetwork[]
) =>
  networks
    .filter(network => isJoinableNetwork(network) && isApart(network, container))
    .toSorted((left, right) => left.name.localeCompare(right.name))

export const candidateName = ({ names, shortId }: Pick<NetworkCandidateContainer, 'names' | 'shortId'>) =>
  names[0] ?? shortId

/** The containers that could join the network and are not in it yet, by name. */
export const containersFor = (network: PlatformNetwork, containers: readonly NetworkCandidateContainer[]) =>
  containers
    .filter(container => isConnectable(container) && isApart(network, container))
    .toSorted((left, right) => candidateName(left).localeCompare(candidateName(right)))

/** What a person typed about the connection. It outlives a change of the network, also where it does not apply. */
export interface ConnectionDraft {
  ipv4Address: string
  ipv6Address: string
  aliases: string[]
}

export const emptyConnection: ConnectionDraft = { ipv4Address: '', ipv6Address: '', aliases: [] }

const addressVersions = { ipv4Address: 4, ipv6Address: 6 } as const satisfies Record<string, IpVersion>

export type AddressField = keyof typeof addressVersions

const addressFields = Object.keys(addressVersions) as AddressField[]

const subnetsOf = ({ subnets }: Pick<PlatformNetwork, 'subnets'>, version: IpVersion) =>
  subnets.filter(subnet => subnet.includes(':') === (version === 6))

export interface AddressChoice {
  field: AddressField
  subnets: string[]
  problem: FixedAddressProblem | null
}

/** What was typed, as far as it applies to this network, and what is wrong with it. */
export const readConnection = (draft: ConnectionDraft, network: PlatformNetwork) => {
  const givesNoChoice = isDefaultBridge(network)
  const addresses = addressFields.flatMap((field): AddressChoice[] => {
    const version = addressVersions[field]
    const subnets = givesNoChoice ? [] : subnetsOf(network, version)
    if (!subnets.length) return []
    const address = draft[field].trim()
    return [{ field, subnets, problem: address ? fixedAddressProblem(address, version, network) : null }]
  })
  const addressOf = (field: AddressField) =>
    addresses.some(choice => choice.field === field) ? draft[field].trim() || undefined : undefined
  const aliases = givesNoChoice ? [] : draft.aliases
  return {
    /** The kinds of address the network can give, each with its subnets. */
    addresses,
    aliasesInvalid: aliases.length > maxNetworkAliases || !aliases.every(alias => networkAliasPattern.test(alias)),
    input: {
      ipv4Address: addressOf('ipv4Address'),
      ipv6Address: addressOf('ipv6Address'),
      aliases: aliases.length ? aliases : undefined
    }
  }
}
