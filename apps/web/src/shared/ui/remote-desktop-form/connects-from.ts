import { localHostId } from '@rebroid/core/contracts/host-values'
import { queryOptions } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { remoteDesktopHostsBffPath, remoteDesktopHostsQueryKey } from '@/shared/model/machines/remote-desktop'
import type { RemoteDesktop, RemoteDesktopHost, RemoteDesktopHosts } from '@/shared/contracts/remote-desktops'

/** Where the account's remote desktops may connect from. An agent comes and goes, so the answer is not kept long. */
export const remoteDesktopHostsQuery = queryOptions({
  queryKey: remoteDesktopHostsQueryKey,
  queryFn: ({ signal }) => getBff<RemoteDesktopHosts>(remoteDesktopHostsBffPath, signal),
  staleTime: 10_000,
  retry: false
})

/** What the form offers: every place that the account may use, and the one that is saved also when it is not among them. */
export const connectingHosts = (
  offered: readonly RemoteDesktopHost[] = [],
  saved?: RemoteDesktop['connectsFrom']
): RemoteDesktopHost[] => {
  if (!saved || offered.some(({ id }) => id === saved.hostId)) return [...offered]
  return [...offered, { id: saved.hostId, name: saved.name, state: saved.state }]
}

/** Where a new one connects from until somebody chooses: this server, unless it is not among the offered. */
export const defaultConnectingHost = (hosts: readonly RemoteDesktopHost[]) => {
  if (hosts.length === 0 || hosts.some(({ id }) => id === localHostId)) return localHostId
  return (hosts.find(({ state }) => state === 'ready') ?? hosts[0])?.id ?? localHostId
}
