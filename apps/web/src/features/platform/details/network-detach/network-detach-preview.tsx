'use client'

import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { readContainerInspect } from '../inspect/docker-inspect'
import { ContainerNetworksSection } from '../runtime-container-detail/container-networks-section'
import { RuntimeNetworkDetail } from '../runtime-network-detail'
import type { PlatformContainer, PlatformNetwork } from '@/shared/contracts/platform'

/** Network detach states for the skeleton contract route and its browser tests. */
type NetworkDetachPreviewState = 'network' | 'container'

const networkId = 'b7e4c2a19f3d5e6a7b8c9d0e1f2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c'
const jellyfinId = '4c1d9e2f3a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f'
const deviceId = '9a8b7c6d5e4f30211203f4e5d6c7b8a9f0e1d2c3b4a5968778695a4b3c2d1e0f'

const network: PlatformNetwork = {
  id: networkId,
  shortId: networkId.slice(0, 12),
  name: 'media-stack',
  driver: 'bridge',
  scope: 'local',
  createdAt: '2026-11-02T09:14:00Z',
  internal: false,
  attachable: false,
  ingress: false,
  labels: { 'com.docker.compose.project': 'media', 'com.docker.compose.network': 'stack' },
  managed: false,
  containers: [jellyfinId, deviceId],
  subnets: ['172.24.0.0/16'],
  gateways: ['172.24.0.1']
}

const container = (overrides: Partial<PlatformContainer> & Pick<PlatformContainer, 'id' | 'names'>) =>
  ({
    shortId: overrides.id.slice(0, 12),
    image: 'jellyfin/jellyfin:10.10',
    imageId: 'sha256:jellyfin',
    command: '/jellyfin/jellyfin',
    createdAt: '2026-11-02T09:14:00Z',
    state: 'running',
    status: 'Up 3 days',
    labels: {},
    managed: false,
    orphaned: false,
    applicationId: null,
    applicationName: null,
    component: null,
    ports: [],
    networks: ['media-stack'],
    ...overrides
  }) satisfies PlatformContainer

const jellyfin = container({
  id: jellyfinId,
  names: ['media-jellyfin-1'],
  labels: { 'com.docker.compose.project': 'media', 'com.docker.compose.service': 'jellyfin' }
})

const device = container({
  id: deviceId,
  names: ['rebroid-app-6a0d2f51'],
  image: 'redroid/redroid:15.0.0-latest',
  imageId: 'sha256:redroid',
  command: '/init qemu=1',
  labels: {
    'com.rebroid.managed': 'true',
    'com.rebroid.application-id': '6a0d2f51-8b3c-4f7e-9c21-5d4e3b2a1f00',
    'com.rebroid.component': 'runtime'
  },
  managed: true,
  applicationId: '6a0d2f51-8b3c-4f7e-9c21-5d4e3b2a1f00',
  applicationName: 'Pixel 8 test',
  component: 'runtime',
  networks: ['rebroid-app-6a0d2f51', 'media-stack']
})

const endpoints = {
  [jellyfinId]: { Name: 'media-jellyfin-1', IPv4Address: '172.24.0.2/16', MacAddress: '02:42:ac:18:00:02' },
  [deviceId]: { Name: 'rebroid-app-6a0d2f51', IPv4Address: '172.24.0.3/16', MacAddress: '02:42:ac:18:00:03' }
}

export const NetworkDetachPreview = ({ state }: { state: NetworkDetachPreviewState }) =>
  state === 'container' ? (
    <StandardPage className='gap-2'>
      <PageContent>
        <ContainerNetworksSection
          hostId='local'
          details={{
            access: null,
            automaticUpdate: null,
            container: jellyfin,
            inspect: {},
            relatedImage: null,
            relatedNetworks: [network]
          }}
          inspect={readContainerInspect({
            NetworkSettings: {
              Networks: {
                'media-stack': {
                  NetworkID: networkId,
                  IPAddress: '172.24.0.2',
                  IPPrefixLen: 16,
                  Gateway: '172.24.0.1',
                  MacAddress: '02:42:ac:18:00:02',
                  Aliases: ['jellyfin']
                }
              }
            }
          })}
          networks={[]}
          egress={null}
        />
      </PageContent>
    </StandardPage>
  ) : (
    <StandardPage className='gap-2'>
      <RuntimeNetworkDetail
        hostId='local'
        details={{
          network,
          inspect: { Containers: endpoints, IPAM: { Config: [{ Subnet: '172.24.0.0/16', Gateway: '172.24.0.1' }] } },
          relatedContainers: [jellyfin, device]
        }}
      />
    </StandardPage>
  )
