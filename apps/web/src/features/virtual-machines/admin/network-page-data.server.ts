import { notFound, unstable_rethrow } from 'next/navigation'
import { requireAdmin } from '@/server/auth/authorization'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import {
  readNetworkConfig,
  readNetworkDhcpLeases,
  readNetworks,
  readNetworkMachines,
  readNetworkXml
} from '@/server/orchestrator/virtual-machines/reads'
import { streamed } from '@/server/streamed'
import type { NetworkPageData, NetworkPageParts, NetworkRead, NetworkXml } from './network-page-model'

/** A read that fails on its own: the page still shows the rest. */
const settle = async <T>(read: () => Promise<T>): Promise<NetworkRead<T>> => {
  try {
    return { value: await read() }
  } catch (error) {
    unstable_rethrow(error)
    return { failed: true }
  }
}

/** A stopped network hands out no addresses, so there is nothing to ask the host for. */
const leasesOf = (active: boolean, hostId: string, uuid: string) =>
  active ? settle(() => readNetworkDhcpLeases(hostId, uuid)) : Promise.resolve({ value: [] })

/** The XML, or the reason there is none: a failed read never fails the page. */
const loadNetworkXml = async (hostId: string, uuid: string): Promise<NetworkXml> => {
  try {
    return { xml: await readNetworkXml(hostId, uuid) }
  } catch (error) {
    unstable_rethrow(error)
    return { failed: true }
  }
}

/** The machines with an interface on the network, or null when they could not be read. */
const loadAttachedMachines = async (hostId: string, networkName: string) => {
  try {
    return await readNetworkMachines(hostId, networkName)
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}

/**
 * One network with its host, and what its sections show as soon as it is there: the attached machines, the running
 * XML, the stored definition and the DHCP leases. An unknown host or network is a 404. A host that has not been read
 * yet has no network to show, so the page carries the host's status instead.
 */
export const loadNetworkPageData = async (
  hostId: string,
  uuid: string
): Promise<(Pick<NetworkPageData, 'host' | 'network'> & { parts?: NetworkPageParts }) | { requestId?: string }> => {
  await requireAdmin()
  const result = await readOrchestratorPage(
    async () => {
      const list = await readNetworks(hostId)
      const wanted = uuid.toLowerCase()
      return { list, network: list.networks.find(network => network.uuid === wanted) ?? null }
    },
    { allowMissing: true }
  )
  if (!result.ok && result.failure.kind === 'missing') notFound()
  if (!result.ok) return { requestId: result.failure.requestId }
  const { list, network } = result.data
  if (!network) {
    if (list.host.available && !list.host.stale) notFound()
    return { host: list.host, network: null }
  }
  const [xml, machines, config, leases] = await Promise.all([
    streamed(loadNetworkXml(hostId, uuid)),
    streamed(loadAttachedMachines(hostId, network.name)),
    streamed(settle(() => readNetworkConfig(hostId, uuid))),
    streamed(leasesOf(network.state === 'active', hostId, uuid))
  ])
  return { host: list.host, network, parts: { xml, machines, config, leases } }
}
