'use client'

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { hostConsolesQueryKey, virtualMachineHostsQueryKey } from './host-model'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const pollMs = 15_000
const waitingPollMs = 3000

/** Console readiness is not in the stream; it changes only with the console service, so a slow poll is enough. */
const streamedConsolesPollMs = 60_000

/** A host whose state changes without any click here: its agent is about to connect, or its key is being authorized. */
const waitingForConnection = (host: VirtualMachineHost) =>
  host.state.state === 'connecting' ||
  host.state.state === 'not-enrolled' ||
  (host.state.state === 'unreachable' && host.state.reason?.code === 'authentication-failed')

/**
 * The hosts, from the server render first. The live stream tells when a host's state moved and the list is read
 * again, so it polls only while a host waits to connect. While the feature is off or the stream is down, it polls.
 * Until the server has answered they are the ones that this tab read last, and `outdated` until they are read again.
 */
export const useLiveHosts = (initialHosts: VirtualMachineHost[] | undefined, featureEnabled: boolean) => {
  const [openedAt] = useState(() => Date.now())
  const queryClient = useQueryClient()
  const streamed = useStreamLive() && featureEnabled
  const hosts = useQuery({
    queryKey: virtualMachineHostsQueryKey,
    queryFn: ({ signal }) => getBff<VirtualMachineHost[]>('/api/bff/virtual-machines/hosts', signal),
    initialData: initialHosts,
    enabled: initialHosts !== undefined,
    // The stream reports host state changes, so the list polls only without it or while a host waits.
    refetchInterval: query => {
      if (query.state.data?.some(waitingForConnection)) return waitingPollMs
      return streamed ? false : pollMs
    }
  })
  const stream = useQuery({
    queryKey: virtualMachineListQueryKey,
    queryFn: readVirtualMachines,
    enabled: featureEnabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false
  })

  const streamedStates = stream.data?.hosts.map(host => `${host.hostId}:${host.state}`).join('|')
  useEffect(() => {
    if (!streamedStates) return
    const current = queryClient.getQueryData<VirtualMachineHost[]>(virtualMachineHostsQueryKey) ?? []
    const known = current.map(host => `${host.id}:${host.state.state}`).sort()
    const live = streamedStates.split('|').sort()
    if (known.join('|') !== live.join('|'))
      void queryClient.invalidateQueries({ queryKey: virtualMachineHostsQueryKey })
  }, [queryClient, streamedStates])

  return {
    hosts: hosts.data,
    list: stream.data,
    outdated: initialHosts === undefined || (hosts.isFetching && hosts.dataUpdatedAt < openedAt)
  }
}

/** The console channel of one host. Only SSH hosts have one that can fail apart from the host, so only they read it. */
export const useHostConsole = (
  host: VirtualMachineHost | undefined,
  featureEnabled: boolean,
  initialConsoles?: HostConsoleStates
) => {
  const streamed = useStreamLive() && featureEnabled
  const consoles = useQuery({
    queryKey: hostConsolesQueryKey,
    queryFn: ({ signal }) => getBff<HostConsoleStates>('/api/bff/virtual-machines/host-consoles', signal),
    enabled: featureEnabled && host?.kind === 'ssh',
    initialData: initialConsoles,
    refetchInterval: streamed ? streamedConsolesPollMs : pollMs
  })
  return host?.kind === 'ssh' ? consoles.data?.[host.id] : undefined
}
