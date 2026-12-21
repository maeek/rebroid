'use client'

import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { actionOk } from '@/shared/actions/action-result'
import { virtualMachinesQueryKey } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { AddHostDialog } from './add-host-dialog'
import { connectedState, hostKey, localHost, sshHost } from './host-fixtures'
import { hostPublicKeyQueryKey, virtualMachineHostsQueryKey } from './host-model'
import { HostPageClient } from './host-page-client'
import { HostsPageClient } from './hosts-page-client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost, VirtualMachineList } from '@/shared/contracts/virtual-machines'

export type HostsPreviewVariant =
  | 'list'
  | 'host'
  | 'host-key-changed'
  | 'host-key-unavailable'
  | 'host-local'
  | 'host-waiting-key'
  | 'host-rekeyed'
  | 'host-unreachable'
  | 'host-connecting'
  | 'host-disabled'
  | 'add-details'
  | 'add-authorize'
  | 'add-connecting'
  | 'add-waiting-key'
  | 'add-unreachable'
  | 'add-key-changed'
  | 'add-connected'

const lab1 = sshHost('lab-1', connectedState, { keyAuthorized: true }, 'Lab 1')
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
      presentedFingerprint: 'SHA256:Wb4eAyU6jFdZc9PqHnS1oXtGkL2vRmI8rNxCs3TuYa0',
      keyAuthorized: true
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
    { keyAuthorized: true },
    'Lab 3'
  ),
  sshHost('lab-4', { state: 'connecting', since: '2026-12-17T10:20:00Z' }, {}, 'Lab 4'),
  sshHost('lab-5', { state: 'disabled' }, { enabled: false, keyAuthorized: true }, 'Lab 5'),
  sshHost(
    'lab-6',
    {
      state: 'unreachable',
      since: '2026-12-17T10:25:00Z',
      reason: { code: 'authentication-failed', message: 'The host did not accept the credentials.' }
    },
    { username: 'rebroid' },
    'Lab 6'
  ),
  sshHost(
    'lab-7',
    {
      state: 'unreachable',
      since: '2026-12-17T10:26:00Z',
      reason: { code: 'connect-timeout', message: 'Connecting to the host timed out.' }
    },
    {},
    'Lab 7'
  )
]

/** The host an add-host preview has just created, in the state its variant shows. */
const addedStates: Partial<Record<HostsPreviewVariant, VirtualMachineHost['state']>> = {
  'add-authorize': { state: 'connecting', since: '2026-12-17T10:30:00Z' },
  'add-connecting': { state: 'connecting', since: '2026-12-17T10:30:00Z' },
  'add-waiting-key': {
    state: 'unreachable',
    since: '2026-12-17T10:30:00Z',
    reason: { code: 'authentication-failed', message: 'The host did not accept the credentials.' }
  },
  'add-unreachable': {
    state: 'unreachable',
    since: '2026-12-17T10:30:00Z',
    reason: { code: 'connection-refused', message: 'The host refused the connection.' }
  },
  'add-key-changed': {
    state: 'host-key-changed',
    since: '2026-12-17T10:30:00Z',
    reason: { code: 'host-key-changed', message: "The host's key changed." }
  },
  'add-connected': connectedState
}
const addedHost = (variant: HostsPreviewVariant) =>
  sshHost(
    'lab-new',
    addedStates[variant] ?? { state: 'connecting' },
    {
      username: 'rebroid',
      pinnedFingerprint: 'SHA256:q3Zx0lJt9rVbYhM2wKfN8uDcE5aPoGsXi1TnLmR7vHk',
      presentedFingerprint: variant === 'add-key-changed' ? 'SHA256:Wb4eAyU6jFdZc9PqHnS1oXtGkL2vRmI8rNxCs3TuYa0' : null
    },
    'Lab new'
  )
const addStep = (variant: HostsPreviewVariant) => (variant === 'add-authorize' ? 'authorize' : 'connect')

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
    icon: null,
    osIcon: null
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

/** Answers the live-resources reads with counters that advance 4 CPUs by 5 s per read at a wandering load. */
const previewResources = () => {
  if (typeof window === 'undefined') return
  let reads = 0
  let busyNs = 0
  let idleNs = 0
  const original = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (!url.endsWith('/resources')) return original(input, init)
    reads += 1
    const load = 0.35 + 0.25 * Math.sin(reads / 2) + 0.05 * Math.sin(reads * 3.1)
    busyNs += 4 * 5e9 * load
    idleNs += 4 * 5e9 * (1 - load)
    const memoryUsedKib = (9 + 2 * Math.sin(reads / 4)) * 1024 * 1024
    const body = actionOk({
      collectedAt: new Date().toISOString(),
      cpuCount: 4,
      cpu: {
        userNs: Math.round(busyNs * 0.8),
        kernelNs: Math.round(busyNs * 0.2),
        idleNs: Math.round(idleNs),
        iowaitNs: 0
      },
      memory: {
        totalKib: 32 * 1024 * 1024,
        freeKib: Math.round(32 * 1024 * 1024 - memoryUsedKib - 6 * 1024 * 1024),
        buffersKib: 1024 * 1024,
        cachedKib: 5 * 1024 * 1024
      }
    })
    return Promise.resolve(Response.json(body))
  }
}

const hostById = (id: string) => hosts.find(host => host.id === id) ?? lab1

/** The Hosts pages on fixture data. Queries are off, so nothing reads the orchestrator. */
export const HostsPreview = ({ variant }: { variant: HostsPreviewVariant }) => {
  const [client] = useState(() => {
    previewResources()
    const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false, staleTime: Infinity } } })
    queryClient.setQueryData(virtualMachineHostsQueryKey, hosts)
    queryClient.setQueryData(virtualMachinesQueryKey, list)
    for (const host of [...hosts, sshHost('lab-new', { state: 'connecting' })])
      queryClient.setQueryData(hostPublicKeyQueryKey(host.id, ''), hostKey)
    return queryClient
  })
  const hostId = {
    host: 'lab-1',
    'host-key-changed': 'lab-2',
    'host-key-unavailable': 'lab-3',
    'host-local': 'local',
    'host-waiting-key': 'lab-6',
    'host-rekeyed': 'lab-1',
    'host-unreachable': 'lab-7',
    'host-connecting': 'lab-4',
    'host-disabled': 'lab-5'
  }[variant as 'host']
  if (variant.startsWith('add-')) {
    const added = addedHost(variant)
    const withAdded = [...hosts, added]
    return (
      <QueryClientProvider client={client}>
        <HostsPageClient
          initialHosts={hosts}
          initialConsoles={consoles}
          featureEnabled
        />
        <AddHostDialog
          open
          hosts={withAdded}
          onOpenChange={() => undefined}
          initial={
            variant === 'add-details' ? undefined : { created: { ...added, ...hostKey }, step: addStep(variant) }
          }
        />
      </QueryClientProvider>
    )
  }
  return (
    <QueryClientProvider client={client}>
      {hostId ? (
        <HostPageClient
          hostId={hostById(hostId).id}
          initialHosts={hosts}
          initialConsoles={consoles}
          featureEnabled
          initialRekeyed={variant === 'host-rekeyed' ? { ...hostKey, pending: true } : undefined}
        />
      ) : (
        <HostsPageClient
          initialHosts={hosts}
          initialConsoles={consoles}
          featureEnabled
        />
      )}
    </QueryClientProvider>
  )
}
