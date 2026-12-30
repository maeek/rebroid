'use client'

import { pagePath, withQuery } from '@/shared/navigation/path'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { RawMachinesPageClient } from './raw-machines-page-client'
import type {
  VirtualMachineDetailRead,
  VirtualMachineList,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { MachineConnections } from '@rebroid/core/virtual-machines/connections'

export const previewAccounts: VirtualMachineAccount[] = [
  { id: 'admin', name: 'Admin', username: 'admin', canOwn: true },
  { id: 'ada', name: 'Ada Lovelace', username: 'ada', canOwn: true },
  { id: 'grace', name: 'Grace Hopper', username: 'grace', canOwn: true },
  { id: 'linus', name: 'Linus', username: 'linus', canOwn: false }
]

const machine = (overrides: Partial<VirtualMachineSummary> & Pick<VirtualMachineSummary, 'uuid' | 'name'>) =>
  ({
    hostId: 'local',
    state: 'running',
    stateReason: 'booted',
    vcpus: 4,
    memoryBytes: 8 * 1024 ** 3,
    firmware: { type: 'uefi', secureBoot: false },
    autostart: false,
    persistent: true,
    restartNeeded: false,
    ownerUserId: null,
    tags: [],
    note: '',
    displayName: null,
    icon: null,
    osIcon: null,
    ...overrides
  }) satisfies VirtualMachineSummary

export const previewList: VirtualMachineList = {
  hosts: [
    {
      hostId: 'local',
      name: 'Local',
      kind: 'local',
      state: 'connected',
      available: true,
      stale: false,
      refreshedAt: '2026-12-17T14:02:00Z'
    },
    {
      hostId: 'lab-2',
      name: 'lab-2',
      kind: 'agent',
      state: 'unreachable',
      available: true,
      stale: true,
      refreshedAt: '2026-12-17T13:40:00Z'
    }
  ],
  machines: [
    machine({
      uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
      name: 'build-ubuntu',
      displayName: 'Build server',
      icon: 'ubuntu',
      ownerUserId: 'ada',
      tags: ['ci', 'linux'],
      autostart: true
    }),
    machine({
      uuid: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      name: 'win11-test',
      icon: 'windows',
      state: 'shutoff',
      stateReason: 'shutdown',
      ownerUserId: 'grace',
      memoryBytes: 16 * 1024 ** 3,
      vcpus: 8
    }),
    machine({
      uuid: '9d2f1b7e-0c3a-4d58-8e61-aa00bb11cc22',
      name: 'legacy-bsd',
      state: 'shutoff',
      stateReason: 'shutdown',
      persistent: false,
      tags: ['legacy'],
      firmware: null
    }),
    machine({ uuid: '3b4c5d6e-7f80-4192-a3b4-c5d6e7f80910', name: 'scratch', state: 'paused', stateReason: 'user' }),
    machine({
      uuid: '5a6b7c8d-9e0f-41a2-b3c4-d5e6f7a8b9c0',
      name: 'broken-xml',
      state: 'shutoff',
      stateReason: 'shutdown',
      vcpus: null,
      memoryBytes: null,
      warning: { code: 'xml-unreadable', message: 'The machine definition could not be parsed.' }
    }),
    machine({
      uuid: 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f',
      hostId: 'lab-2',
      name: 'db-debian',
      icon: 'debian',
      ownerUserId: 'ada',
      tags: ['db'],
      displayName: 'Database'
    })
  ]
}

const detailMachine = previewList.machines[0]

export const previewDetail: VirtualMachineDetailRead = {
  host: previewList.hosts[0],
  machine: {
    ...detailMachine,
    note: 'Nightly builds run here.',
    disks: [
      {
        target: 'vda',
        bus: 'virtio',
        device: 'disk',
        source: { kind: 'file', path: '/var/lib/libvirt/images/build-ubuntu.qcow2' }
      },
      { target: 'sda', bus: 'sata', device: 'cdrom', source: null }
    ],
    interfaces: [
      { mac: '52:54:00:ab:cd:ef', model: 'virtio', attachment: { kind: 'network', network: 'default' } },
      { mac: '52:54:00:12:34:56', model: 'e1000e', attachment: { kind: 'bridge', bridge: 'br0' } }
    ],
    graphics: [
      { type: 'vnc', listen: { kind: 'socket', path: '/var/lib/libvirt/qemu/build.vnc' } },
      { type: 'spice', listen: { kind: 'address', address: '127.0.0.1', port: 5901 } }
    ]
  },
  console: {
    vnc: { state: 'ready', reason: null, hasPassword: false },
    pointer: 'tablet',
    clipboard: { state: 'agent-connected', reason: null },
    keyboardLayout: 'us',
    automation: { automation: 'idle', viewerInput: 'allow' }
  }
}

export const RawMachinesPreview = () => (
  <RawMachinesPageClient
    source={{ value: { ok: true, data: previewList } }}
    accounts={{ value: previewAccounts }}
  />
)

export const previewHardwareLinks = {
  disks: {
    vda: {
      href: withQuery(
        pagePath('/admin/virtual-machines/storage-pools/[hostId]/[poolUuid]', {
          hostId: 'local',
          poolUuid: 'default-pool'
        }),
        { volume: 'build-ubuntu.qcow2' }
      ),
      pool: 'default',
      volume: 'build-ubuntu.qcow2'
    }
  },
  networks: {
    default: pagePath('/admin/virtual-machines/networks/[hostId]/[networkUuid]', {
      hostId: 'local',
      networkUuid: 'default-network'
    })
  }
}

/** Connections linked to the machine: one at an address the host finds, and one that someone typed. */
export const previewConnections: MachineConnections = {
  connections: [
    {
      id: '1f0c6f5e-52c1-4b8e-9d0a-8f6f0a5b2c11',
      name: 'Shell',
      protocol: 'ssh',
      host: null,
      port: 22,
      ...plainConnectionAccess,
      username: 'builder',
      identity: { pinned: `SHA256:${'k'.repeat(43)}`, offered: null },
      createdAt: '2026-12-20T10:00:00.000Z'
    },
    {
      id: '2a7d3b90-6c1f-4f7a-8f0e-0d9b1c7e4d22',
      name: 'Second desktop',
      protocol: 'vnc',
      host: 'build.lab.example',
      port: 5901,
      ...plainConnectionAccess,
      identity: { pinned: null, offered: null },
      createdAt: '2026-12-21T10:00:00.000Z'
    }
  ],
  typedAddresses: true,
  foundAddresses: 'available'
}
