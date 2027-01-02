'use client'

import { useState, type ComponentProps } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { actionOk } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { AddHostDialog } from './add-host-dialog'
import { agentCommands, agentHost, connectedState, hostEnrolment, hostKey, localHost, sshHost } from './host-fixtures'
import { hostPublicKeyQueryKey, virtualMachineHostsQueryKey } from './host-model'
import { HostPageClient } from './host-page-client'
import { HostsPageClient } from './hosts-page-client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost, VirtualMachineList } from '@/shared/contracts/virtual-machines'

export type HostsPreviewVariant =
  | 'list'
  | 'host'
  | 'host-local'
  | 'host-local-settings'
  | 'host-not-enrolled'
  | 'host-duplicate'
  | 'host-unreachable'
  | 'host-connecting'
  | 'host-disabled'
  | 'host-ssh'
  | 'host-ssh-settings'
  | 'host-ssh-key-changed'
  | 'host-ssh-key-unavailable'
  | 'host-ssh-waiting-key'
  | 'host-ssh-unreachable'
  | 'host-ssh-rekeyed'
  | 'host-ssh-switch'
  | 'add-details'
  | 'add-agent'
  | 'add-expired'
  | 'add-connected'
  | 'add-ssh-details'
  | 'add-ssh-authorize'
  | 'add-ssh-connecting'
  | 'add-ssh-waiting-key'
  | 'add-ssh-unreachable'
  | 'add-ssh-key-changed'
  | 'add-ssh-connected'

const pinnedFingerprint = 'SHA256:q3Zx0lJt9rVbYhM2wKfN8uDcE5aPoGsXi1TnLmR7vHk'
const changedFingerprint = 'SHA256:Wb4eAyU6jFdZc9PqHnS1oXtGkL2vRmI8rNxCs3TuYa0'
const keyChanged: VirtualMachineHost['state'] = {
  state: 'host-key-changed',
  since: '2026-12-17T10:12:00Z',
  reason: { code: 'host-key-changed', message: "The host's key changed." }
}
const keyNotAccepted: VirtualMachineHost['state'] = {
  state: 'unreachable',
  since: '2026-12-17T10:25:00Z',
  reason: { code: 'authentication-failed', message: 'The host did not accept the credentials.' }
}

const lab1 = agentHost('lab-1', connectedState, { name: 'Lab 1' })
const hosts: VirtualMachineHost[] = [
  localHost,
  lab1,
  agentHost('lab-2', connectedState, {
    name: 'Lab 2',
    agent: {
      version: '0.9.0',
      address: '192.0.2.12',
      duplicate: { at: '2026-12-17T10:12:00Z', address: '192.0.2.40' }
    }
  }),
  agentHost(
    'lab-3',
    {
      state: 'unreachable',
      since: '2026-12-17T09:58:00Z',
      reason: { code: 'agent-disconnected', message: 'The agent is not connected.' }
    },
    { name: 'Lab 3' }
  ),
  agentHost('lab-4', { state: 'connecting', since: '2026-12-17T10:20:00Z' }, { name: 'Lab 4' }),
  agentHost('lab-5', { state: 'disabled' }, { name: 'Lab 5' }),
  agentHost('lab-6', { state: 'not-enrolled', since: '2026-12-17T10:25:00Z' }, { name: 'Lab 6' }),
  sshHost('attic-1', connectedState, { pinnedFingerprint, keyAuthorized: true }, 'Attic 1'),
  sshHost(
    'attic-2',
    keyChanged,
    { pinnedFingerprint, presentedFingerprint: changedFingerprint, keyAuthorized: true },
    'Attic 2'
  ),
  sshHost(
    'attic-3',
    {
      state: 'unreachable',
      since: '2026-12-17T09:58:00Z',
      reason: { code: 'key_unavailable', message: "The host's private key cannot be opened." }
    },
    { keyAuthorized: true },
    'Attic 3'
  ),
  sshHost('attic-4', keyNotAccepted, { username: 'rebroid' }, 'Attic 4'),
  sshHost(
    'attic-5',
    {
      state: 'unreachable',
      since: '2026-12-17T10:26:00Z',
      reason: { code: 'connect-timeout', message: 'Connecting to the host timed out.' }
    },
    {},
    'Attic 5'
  )
]

const consoles: HostConsoleStates = {
  'attic-1': { session: 'open', failure: null },
  'attic-2': { session: 'idle', failure: { reason: 'console_forwarding_refused', at: '2026-12-17T10:00:00Z' } }
}

const notEnrolled = agentHost('lab-new', { state: 'not-enrolled', since: '2026-12-17T10:30:00Z' }, { name: 'Lab new' })

/** The SSH host an add-host preview has just created, in the state its variant shows. */
const addedSshStates: Partial<Record<HostsPreviewVariant, VirtualMachineHost['state']>> = {
  'add-ssh-authorize': { state: 'connecting', since: '2026-12-17T10:30:00Z' },
  'add-ssh-connecting': { state: 'connecting', since: '2026-12-17T10:30:00Z' },
  'add-ssh-waiting-key': keyNotAccepted,
  'add-ssh-unreachable': {
    state: 'unreachable',
    since: '2026-12-17T10:30:00Z',
    reason: { code: 'connection-refused', message: 'The host refused the connection.' }
  },
  'add-ssh-key-changed': keyChanged,
  'add-ssh-connected': connectedState
}

/** What an add-host preview opens with: the host it added, or only the connection chosen. */
const addPreview = (
  variant: HostsPreviewVariant
): { added?: VirtualMachineHost; initial?: ComponentProps<typeof AddHostDialog>['initial'] } => {
  if (variant === 'add-details') return {}
  if (variant === 'add-ssh-details') return { initial: { kind: 'ssh' } }
  const sshState = addedSshStates[variant]
  if (sshState) {
    const added = sshHost(
      'lab-new',
      sshState,
      {
        username: 'rebroid',
        pinnedFingerprint,
        presentedFingerprint: variant === 'add-ssh-key-changed' ? changedFingerprint : null
      },
      'Lab new'
    )
    return {
      added,
      initial: {
        kind: 'ssh',
        created: { host: added, enrolment: null, publicKey: hostKey },
        step: variant === 'add-ssh-authorize' ? 'authorize' : 'connect'
      }
    }
  }
  return {
    added: variant === 'add-connected' ? agentHost('lab-new', connectedState, { name: 'Lab new' }) : notEnrolled,
    initial: {
      kind: 'agent',
      created: {
        host: notEnrolled,
        enrolment: hostEnrolment(variant === 'add-expired' ? '2026-12-17T10:45:00Z' : undefined),
        publicKey: null
      }
    }
  }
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
    restartNeeded: false,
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
      kind: 'agent',
      state: 'connected',
      available: true,
      stale: false,
      refreshedAt: null
    },
    {
      hostId: 'attic-1',
      name: 'Attic 1',
      kind: 'ssh',
      state: 'connected',
      available: true,
      stale: false,
      refreshedAt: null
    }
  ],
  machines: [...machines('local', 2), ...machines('lab-1', 5), ...machines('attic-1', 3)]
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
    queryClient.setQueryData(virtualMachineListQueryKey, list)
    for (const id of [...hosts.map(host => host.id), 'lab-new'])
      queryClient.setQueryData(hostPublicKeyQueryKey(id), hostKey)
    return queryClient
  })
  const hostId = {
    host: 'lab-1',
    'host-local': 'local',
    'host-local-settings': 'local',
    'host-not-enrolled': 'lab-6',
    'host-duplicate': 'lab-2',
    'host-unreachable': 'lab-3',
    'host-connecting': 'lab-4',
    'host-disabled': 'lab-5',
    'host-ssh': 'attic-1',
    'host-ssh-settings': 'attic-1',
    'host-ssh-key-changed': 'attic-2',
    'host-ssh-key-unavailable': 'attic-3',
    'host-ssh-waiting-key': 'attic-4',
    'host-ssh-unreachable': 'attic-5',
    'host-ssh-rekeyed': 'attic-1',
    'host-ssh-switch': 'attic-1'
  }[variant as 'host']
  if (variant.startsWith('add-')) {
    const { added, initial } = addPreview(variant)
    return (
      <FeatureFlagsProvider>
        <QueryClientProvider client={client}>
          <HostsPageClient
            source={{ value: { ok: true, data: hosts } }}
            commands={{ value: agentCommands }}
            dockerEnabled
            featureEnabled
          />
          <AddHostDialog
            open
            hosts={added ? [...hosts, added] : hosts}
            commands={agentCommands}
            dockerEnabled
            onOpenChange={() => undefined}
            initial={initial}
          />
        </QueryClientProvider>
      </FeatureFlagsProvider>
    )
  }
  const host = hostId ? hostById(hostId) : null
  return (
    <FeatureFlagsProvider>
      <QueryClientProvider client={client}>
        {host ? (
          <HostPageClient
            hostId={host.id}
            initialHosts={hosts}
            initialConsoles={consoles}
            inventory={{ value: { networks: null, pools: null } }}
            featureEnabled
            dockerEnabled
            remoteDesktopsEnabled
            view={variant.endsWith('-settings') || variant === 'host-ssh-rekeyed' ? 'settings' : 'overview'}
            initialRekeyed={variant === 'host-ssh-rekeyed' ? { ...hostKey, pending: true } : undefined}
            initialSwitch={variant === 'host-ssh-switch' ? hostEnrolment() : undefined}
          />
        ) : (
          <HostsPageClient
            source={{ value: { ok: true, data: hosts } }}
            commands={{ value: agentCommands }}
            dockerEnabled
            featureEnabled
          />
        )}
      </QueryClientProvider>
    </FeatureFlagsProvider>
  )
}
