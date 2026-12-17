'use client'

import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { virtualMachinesQueryKey } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { connectedState, hostKey, localHost, sshHost } from './host-fixtures'
import { hostPublicKeyQueryKey, virtualMachineHostsQueryKey } from './host-model'
import { HostPageClient } from './host-page-client'
import { HostsPageClient } from './hosts-page-client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost, VirtualMachineList } from '@/shared/contracts/virtual-machines'

export type HostsPreviewVariant =
  'list' | 'list-feature-off' | 'host' | 'host-key-changed' | 'host-key-unavailable' | 'host-local'

const lab1 = sshHost('lab-1', connectedState, {}, 'Lab 1')
const hosts: VirtualMachineHost[] = [
  localHost,
  lab1,
  sshHost(
    'lab-2',
    {
      state: 'host-key-changed',
      since: '2026-12-17T10:12:00Z',
      reason: { code: 'host-key-changed', message: "The host's key changed." }
    },
    {
      pinnedFingerprint: 'SHA256:q3Zx0lJt9rVbYhM2wKfN8uDcE5aPoGsXi1TnLmR7vHk',
      presentedFingerprint: 'SHA256:Wb4eAyU6jFdZc9PqHnS1oXtGkL2vRmI8rNxCs3TuYa0'
    },
    'Lab 2'
  ),
  sshHost(
    'lab-3',
    {
      state: 'unreachable',
      since: '2026-12-17T09:58:00Z',
      reason: { code: 'key_unavailable', message: "The host's private key cannot be opened." }
    },
    {},
    'Lab 3'
  ),
  sshHost('lab-4', { state: 'connecting', since: '2026-12-17T10:20:00Z' }, {}, 'Lab 4'),
  sshHost('lab-5', { state: 'disabled' }, { enabled: false }, 'Lab 5')
]

const consoles: HostConsoleStates = {
  local: { session: 'n/a', failure: null },
  'lab-1': { session: 'open', failure: null },
  'lab-2': { session: 'idle', failure: { reason: 'console_forwarding_refused', at: '2026-12-17T10:00:00Z' } }
}

const machines = (hostId: string, count: number): VirtualMachineList['machines'] =>
  Array.from({ length: count }, (_, index) => ({
    hostId,
    uuid: `00000000-0000-4000-8000-${hostId.length}${index}`.padEnd(36, '0'),
    name: `vm-${index}`,
    state: 'running',
    stateReason: 'booted',
    vcpus: 2,
    memoryBytes: 2 ** 31,
    firmware: null,
    autostart: false,
    persistent: true,
    ownerUserId: null,
    tags: [],
    note: '',
    displayName: null,
    icon: null
  }))

const list: VirtualMachineList = {
  hosts: [
    {
      hostId: 'local',
      name: 'This server',
      kind: 'local',
      state: 'connected',
      available: true,
      stale: false,
      refreshedAt: null
    },
    {
      hostId: 'lab-1',
      name: 'Lab 1',
      kind: 'ssh',
      state: 'connected',
      available: true,
      stale: false,
      refreshedAt: null
    }
  ],
  machines: [...machines('local', 2), ...machines('lab-1', 5)]
}

const hostById = (id: string) => hosts.find(host => host.id === id) ?? lab1

/** The Hosts pages on fixture data. Queries are off, so nothing reads the orchestrator. */
export const HostsPreview = ({ variant }: { variant: HostsPreviewVariant }) => {
  const [client] = useState(() => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false, staleTime: Infinity } } })
    queryClient.setQueryData(virtualMachineHostsQueryKey, hosts)
    queryClient.setQueryData(virtualMachinesQueryKey, list)
    for (const host of hosts) queryClient.setQueryData(hostPublicKeyQueryKey(host.id, ''), hostKey)
    return queryClient
  })
  const featureEnabled = variant !== 'list-feature-off'
  const hostId = { host: 'lab-1', 'host-key-changed': 'lab-2', 'host-key-unavailable': 'lab-3', 'host-local': 'local' }[
    variant as 'host' | 'host-key-changed' | 'host-key-unavailable' | 'host-local'
  ]
  return (
    <>
      <QueryClientProvider client={client}>
        {hostId ? (
          <HostPageClient
            hostId={hostById(hostId).id}
            initialHosts={hosts}
            initialConsoles={consoles}
            featureEnabled={featureEnabled}
          />
        ) : (
          <HostsPageClient
            initialHosts={hosts}
            initialConsoles={consoles}
            featureEnabled={featureEnabled}
          />
        )}
      </QueryClientProvider>
    </>
  )
}
