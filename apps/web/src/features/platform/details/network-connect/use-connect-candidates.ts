import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { candidateName, containersFor, networksFor } from './network-connect-model'
import type { NetworkCandidateContainer, PlatformNetwork } from '@/shared/contracts/platform'

/** What the dialog starts from: a container that looks for a network, or a network that looks for a container. */
export type ConnectTarget = { hostId: string } & (
  { container: Pick<NetworkCandidateContainer, 'id' | 'shortId' | 'names' | 'networks'> } | { network: PlatformNetwork }
)

/** One of the networks or containers to choose from. A network comes along, because its subnets decide the form. */
export interface ConnectCandidate {
  id: string
  name: string
  description: string
  network?: PlatformNetwork
}

const readCandidates = async (target: ConnectTarget, signal: AbortSignal): Promise<ConnectCandidate[]> => {
  const host = `/api/bff/platform/hosts/${encodeURIComponent(target.hostId)}`
  if ('network' in target) {
    const containers = await getBff<NetworkCandidateContainer[]>(`${host}/network-candidates`, signal)
    return containersFor(target.network, containers).map(container => ({
      id: container.id,
      name: candidateName(container),
      description: container.image
    }))
  }
  const networks = await getBff<PlatformNetwork[]>(`${host}/networks`, signal)
  return networksFor(target.container, networks).map(network => ({
    id: network.id,
    name: network.name,
    description: [network.driver, ...network.subnets].join(', '),
    network
  }))
}

/** What can be connected, read when the dialog opens and never kept for the next time. */
export const useConnectCandidates = (target: ConnectTarget) =>
  useQuery({
    // By the ids alone, so that a refresh of the page behind the dialog does not empty the list.
    queryKey: [
      'platform',
      'connect-candidates',
      target.hostId,
      'network' in target ? { network: target.network.id } : { container: target.container.id }
    ],
    queryFn: ({ signal }) => readCandidates(target, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false
  })
