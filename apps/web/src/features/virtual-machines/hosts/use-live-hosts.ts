'use client'

import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import { readVirtualMachines, virtualMachinesQueryKey } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { hostConsolesQueryKey, virtualMachineHostsQueryKey } from './host-model'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const pollMs = 15_000
const connectingPollMs = 3000

/** A host that is connecting or whose key the host has not accepted yet: the state that changes without any click. */
const waitingForConnection = (host: VirtualMachineHost) =>
  host.state.state === 'connecting' ||
  (host.state.state === 'unreachable' && host.state.reason?.code === 'authentication-failed')

/**
 * The hosts, from the server render first. While the feature is on, the live stream tells when a host's state moved
 * and the list is read again; the feature being off leaves the stream unavailable, so the list polls instead.
 */
export const useLiveHosts = (
  initialHosts: VirtualMachineHost[],
  streamed: boolean,
  initialConsoles: HostConsoleStates = {}
) => {
  const queryClient = useQueryClient()
  const hosts = useQuery({
    queryKey: virtualMachineHostsQueryKey,
    queryFn: ({ signal }) => getBff<VirtualMachineHost[]>('/api/bff/virtual-machines/hosts', signal),
    initialData: initialHosts,
    refetchInterval: query => (query.state.data?.some(waitingForConnection) ? connectingPollMs : pollMs)
  })
  const consoles = useQuery({
    queryKey: hostConsolesQueryKey,
    queryFn: ({ signal }) => getBff<HostConsoleStates>('/api/bff/virtual-machines/host-consoles', signal),
    initialData: initialConsoles,
    refetchInterval: pollMs
  })
  const stream = useQuery({
    queryKey: virtualMachinesQueryKey,
    queryFn: ({ signal }) => readVirtualMachines(signal),
    enabled: streamed,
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

  return { hosts: hosts.data, list: stream.data, consoles: consoles.data }
}
