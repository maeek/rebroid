'use client'

import { NetworkPageClient } from './network-page-client'
import { NetworksPageClient } from './networks-page-client'
import { StoragePoolsPageClient } from './storage-pools-page-client'
import { VolumesPageClient, type VolumesPageData } from './volumes-page-client'
import type { HostRead } from './inventory-model'
import type { NetworkPageData } from './network-page-model'
import type {
  HostReadStatus,
  VirtualMachineNetworkConfig,
  VirtualMachineNetworkList,
  VirtualMachineStoragePoolList,
  VirtualMachineSummary,
  VirtualMachineVolumeList
} from '@/shared/contracts/virtual-machines'

const GiB = 1024 ** 3

const status = (hostId: string, name: string, overrides: Partial<HostReadStatus> = {}): HostReadStatus => ({
  hostId,
  name,
  kind: hostId === 'local' ? 'local' : 'agent',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: '2026-12-17T14:02:00Z',
  ...overrides
})

const localStatus = status('local', 'This server')
const labStatus = status('lab-1', 'Lab 1')
/** Went down after it was read: its last known inventory stays. */
const staleStatus = status('lab-2', 'Lab 2', {
  state: 'unreachable',
  stale: true,
  refreshedAt: '2026-12-17T13:40:00Z'
})
/** Never read since Rebroid started: there is nothing to show yet. */
const unknownStatus = status('lab-3', 'Lab 3', {
  state: 'connecting',
  available: false,
  stale: false,
  refreshedAt: null
})

const network = (
  hostId: string,
  uuid: string,
  name: string,
  overrides: Partial<VirtualMachineNetworkList['networks'][number]> = {}
): VirtualMachineNetworkList['networks'][number] => ({
  hostId,
  uuid,
  name,
  state: 'active',
  autostart: true,
  forward: 'nat',
  bridge: 'virbr0',
  ipRanges: [
    {
      family: 'ipv4',
      address: '192.168.122.1',
      prefix: 24,
      dhcpRanges: [{ start: '192.168.122.2', end: '192.168.122.254' }]
    }
  ],
  ...overrides
})

export const previewNetworkReads: HostRead<VirtualMachineNetworkList>[] = [
  {
    hostId: 'local',
    name: 'This server',
    list: {
      host: localStatus,
      networks: [
        network('local', 'n-1', 'default'),
        network('local', 'n-2', 'isolated-lab', {
          forward: 'isolated',
          bridge: 'virbr1',
          autostart: false,
          state: 'inactive',
          ipRanges: [{ family: 'ipv4', address: '10.20.0.1', prefix: 24, dhcpRanges: [] }]
        })
      ]
    }
  },
  {
    hostId: 'lab-1',
    name: 'Lab 1',
    list: {
      host: labStatus,
      networks: [
        network('lab-1', 'n-3', 'default'),
        network('lab-1', 'n-4', 'host-bridge', { forward: 'bridge', bridge: 'br0', ipRanges: [] })
      ]
    }
  },
  {
    hostId: 'lab-2',
    name: 'Lab 2',
    list: { host: staleStatus, networks: [network('lab-2', 'n-5', 'default')] }
  },
  { hostId: 'lab-3', name: 'Lab 3', list: { host: unknownStatus, networks: [] } },
  { hostId: 'lab-4', name: 'Lab 4', list: null }
]

const pool = (
  hostId: string,
  uuid: string,
  name: string,
  overrides: Partial<VirtualMachineStoragePoolList['pools'][number]> = {}
): VirtualMachineStoragePoolList['pools'][number] => ({
  hostId,
  uuid,
  name,
  state: 'running',
  autostart: true,
  capacityBytes: 500 * GiB,
  allocationBytes: 180 * GiB,
  availableBytes: 320 * GiB,
  type: 'dir',
  path: '/var/lib/libvirt/images',
  ...overrides
})

export const previewPoolReads: HostRead<VirtualMachineStoragePoolList>[] = [
  {
    hostId: 'local',
    name: 'This server',
    list: {
      host: localStatus,
      pools: [
        pool('local', '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01', 'default'),
        pool('local', '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', 'fast', {
          type: 'zfs',
          path: null,
          capacityBytes: 200 * GiB,
          allocationBytes: 192 * GiB,
          availableBytes: 8 * GiB
        })
      ]
    }
  },
  {
    hostId: 'lab-1',
    name: 'Lab 1',
    list: {
      host: labStatus,
      pools: [
        pool('lab-1', '9d2f1b7e-0c3a-4d58-8e61-aa00bb11cc22', 'empty', {
          capacityBytes: 100 * GiB,
          allocationBytes: 0,
          availableBytes: 100 * GiB,
          path: '/srv/empty'
        }),
        pool('lab-1', '3b4c5d6e-7f80-4192-a3b4-c5d6e7f80910', 'offline', {
          state: 'inactive',
          autostart: false,
          capacityBytes: 0,
          allocationBytes: 0,
          availableBytes: 0
        })
      ]
    }
  },
  {
    hostId: 'lab-2',
    name: 'Lab 2',
    list: { host: staleStatus, pools: [pool('lab-2', 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f', 'default')] }
  },
  { hostId: 'lab-3', name: 'Lab 3', list: { host: unknownStatus, pools: [] } },
  { hostId: 'lab-4', name: 'Lab 4', list: null }
]

const volumes = (list: VirtualMachineVolumeList['volumes'], users: Record<string, string[]> = {}): VolumesPageData => {
  const [first] = previewPoolReads
  return {
    hostName: 'This server',
    pool: first.list?.pools[0] ?? null,
    volumes: {
      host: localStatus,
      volumes: list
    },
    users
  }
}

const poolUuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'

export const previewVolumes: VolumesPageData = volumes(
  [
    {
      hostId: 'local',
      poolUuid,
      name: 'build-ubuntu.qcow2',
      format: 'qcow2',
      capacityBytes: 64 * GiB,
      allocationBytes: 21 * GiB
    },
    {
      hostId: 'local',
      poolUuid,
      name: 'win11-test.qcow2',
      format: 'qcow2',
      capacityBytes: 128 * GiB,
      allocationBytes: 96 * GiB
    },
    {
      hostId: 'local',
      poolUuid,
      name: 'ubuntu-24.04.iso',
      format: 'iso',
      capacityBytes: 6 * GiB,
      allocationBytes: 6 * GiB
    },
    { hostId: 'local', poolUuid, name: 'unreadable.img', format: null, capacityBytes: null, allocationBytes: null }
  ],
  { 'win11-test.qcow2': ['win11-dev'] }
)

export const previewEmptyVolumes: VolumesPageData = volumes([])

const attachedMachine = (name: string, uuid: string, state: VirtualMachineSummary['state']): VirtualMachineSummary => ({
  hostId: 'local',
  uuid,
  name,
  state,
  stateReason: state === 'running' ? 'booted' : 'shutdown',
  vcpus: 2,
  memoryBytes: 4 * GiB,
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
})

const networkXml = `<network>
  <name>default</name>
  <uuid>6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c11</uuid>
  <forward mode='nat'/>
  <bridge name='virbr0' stp='on' delay='0'/>
  <ip address='192.168.122.1' netmask='255.255.255.0'>
    <dhcp>
      <range start='192.168.122.2' end='192.168.122.254'/>
    </dhcp>
  </ip>
</network>`

const networkConfig: VirtualMachineNetworkConfig = {
  revision: 'r1',
  name: 'default',
  active: true,
  xml: networkXml,
  restartPending: false,
  settings: {
    forward: { mode: 'nat', device: null, interfaces: [], natPorts: null },
    bridge: { name: 'virbr0', stp: true, delay: 0 },
    mtu: null,
    domain: { name: null, localOnly: false },
    ips: [
      {
        family: 'ipv4',
        address: '192.168.122.1',
        prefix: 24,
        dhcp: { ranges: [{ start: '192.168.122.2', end: '192.168.122.254' }], hosts: [] }
      }
    ],
    dns: { enabled: true, forwarders: [], hosts: [] },
    portGroups: [],
    bandwidth: { inbound: null, outbound: null }
  }
}

const networkPage = (overrides: Partial<VirtualMachineNetworkList['networks'][number]> = {}): NetworkPageData => ({
  host: localStatus,
  network: network('local', '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c11', 'default', overrides),
  xml: { xml: { host: localStatus, xml: networkXml } },
  machines: [
    {
      ...attachedMachine('build-ubuntu', 'a1000000-0000-4000-8000-000000000001', 'running'),
      macs: ['52:54:00:aa:01:01']
    },
    { ...attachedMachine('win11-test', 'a1000000-0000-4000-8000-000000000002', 'shutoff'), macs: ['52:54:00:aa:01:02'] }
  ],
  config: { value: networkConfig },
  leases: {
    value: [
      {
        interfaceName: 'virbr0',
        family: 'ipv4',
        ip: '192.168.122.45',
        prefix: 24,
        mac: '52:54:00:aa:01:01',
        hostname: 'build-ubuntu',
        clientId: null,
        expiresAt: '2026-12-21T14:00:00.000Z'
      }
    ]
  }
})

export const previewNetworkPage = networkPage()
export const previewStoppedNetworkPage = networkPage({
  state: 'inactive',
  autostart: false,
  forward: 'isolated',
  bridge: 'virbr1',
  ipRanges: [{ family: 'ipv4', address: '10.20.0.1', prefix: 24, dhcpRanges: [] }]
})

export type VmInventoryPreviewVariant =
  | 'networks'
  | 'networks-lab-1'
  | 'network'
  | 'network-configuration'
  | 'network-stopped'
  | 'pools'
  | 'volumes'
  | 'volumes-empty'

/** The networks and storage pool pages on fixture data. */
export const VmInventoryPreview = ({ variant }: { variant: VmInventoryPreviewVariant }) => (
  <>
    {variant === 'networks' || variant === 'networks-lab-1' ? (
      <NetworksPageClient
        source={{ value: { ok: true, data: previewNetworkReads } }}
        host={variant === 'networks-lab-1' ? 'lab-1' : undefined}
      />
    ) : null}
    {variant === 'network' ? <NetworkPageClient data={previewNetworkPage} /> : null}
    {variant === 'network-configuration' ? (
      <NetworkPageClient
        data={previewNetworkPage}
        view='configuration'
      />
    ) : null}
    {variant === 'network-stopped' ? <NetworkPageClient data={previewStoppedNetworkPage} /> : null}
    {variant === 'pools' ? <StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} /> : null}
    {variant === 'volumes' || variant === 'volumes-empty' ? (
      <VolumesPageClient
        data={variant === 'volumes' ? previewVolumes : previewEmptyVolumes}
        poolUuid={poolUuid}
      />
    ) : null}
  </>
)
