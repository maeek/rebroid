import { notFound, unstable_rethrow } from 'next/navigation'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import {
  readNetworkConfig,
  readNetworkDhcpLeases,
  readNetworks,
  readNetworkMachines,
  readNetworkXml
} from '@/server/orchestrator/virtual-machines/reads'
import type { NetworkView } from './network-model'
import type { NetworkPageData, NetworkRead, NetworkXml } from './network-page-model'

/** A read that fails on its own: the page still shows the rest. */
const settle = async <T>(read: () => Promise<T>): Promise<NetworkRead<T>> => {
  try {
    return { value: await read() }
  } catch (error) {
    unstable_rethrow(error)
    return { failed: true }
  }
}

const skipped = Promise.resolve(undefined)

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
 * One network with its host, attached machines and what the view shows: the running XML, the stored definition or
 * the DHCP leases. An unknown host or network is a 404. A host that has not
 * been read yet has no network to show, so the page carries the host's status instead.
 */
export const loadNetworkPageData = async (
  hostId: string,
  uuid: string,
  view: NetworkView = 'overview'
): Promise<NetworkPageData | { requestId?: string }> => {
  await requireAdmin()
  const result = await readOrchestratorPage(
    async () => {
      const list = await readNetworks(hostId)
      const wanted = uuid.toLowerCase()
      return { list, network: list.networks.find(network => network.uuid === wanted) ?? null }
    },
    { allowMissing: true }
  ).catch(error => {
    unstable_rethrow(error)
    if (error instanceof PublicActionError && (error.status === 400 || error.status === 404)) return null
    throw error
  })
  if (result === null || (!result.ok && result.failure.kind === 'missing')) notFound()
  if (!result.ok) return { requestId: result.failure.requestId }
  const { list, network } = result.data
  if (!network) {
    if (list.host.available && !list.host.stale) notFound()
    return { host: list.host, network: null, xml: { failed: true }, machines: null }
  }
  const wantsXml = view === 'overview' || view === 'xml'
  const wantsConfig = view === 'configuration' || view === 'xml' || view === 'leases'
  const wantsLeases = view === 'leases' || view === 'machines'
  const [xml, machines, config, leases] = await Promise.all([
    wantsXml ? loadNetworkXml(hostId, uuid) : Promise.resolve<NetworkXml>({ failed: true }),
    loadAttachedMachines(hostId, network.name),
    wantsConfig ? settle(() => readNetworkConfig(hostId, uuid)) : skipped,
    wantsLeases ? leasesOf(network.state === 'active', hostId, uuid) : skipped
  ])
  return {
    host: list.host,
    network,
    xml,
    machines,
    ...(config ? { config } : {}),
    ...(leases ? { leases } : {})
  }
}
