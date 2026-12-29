import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { imageHref } from '@/features/platform/components/runtime-images-section-model'
import { RuntimeImagePageContent } from './runtime-image-detail'
import { RuntimeNetworkPageContent } from './runtime-network-detail'
import type { ImageOnHost } from './image-configuration-section'
import type { PlatformNetworkDetails } from '@/shared/contracts/platform'

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() })
}))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({
  pullPlatformImageAction: vi.fn(),
  removePlatformImageAction: vi.fn()
}))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({
  detachPlatformNetworkContainerAction: vi.fn(),
  removePlatformNetworkAction: vi.fn()
}))

const imagePath = imageHref({ hostId: 'local', id: 'image-id' })

const image = (overrides: Partial<ImageOnHost['image']> = {}, inspect: Record<string, unknown> = {}): ImageOnHost => ({
  hostId: 'local',
  image: {
    id: 'image-id',
    shortId: 'image',
    repoTags: ['nginx:latest'],
    repoDigests: [],
    sizeBytes: 1024,
    sharedSizeBytes: -1,
    virtualSizeBytes: 1024,
    createdAt: '2026-01-01T10:00:00Z',
    labels: {},
    managed: false,
    containers: 0,
    // The orchestrator answers with this for every image of its own host.
    runtimeMetadata: {
      runtimeKind: 'generic',
      androidVersion: null,
      architecture: null,
      gmsMode: 'none',
      signatureSpoofing: 'not_applicable'
    },
    runtimeMetadataSource: 'name',
    applications: [],
    update: null,
    updateReference: null,
    updateCheckedAt: null,
    ...overrides
  },
  relatedContainers: [],
  inspect
})

const redroid = {
  repoTags: ['redroid/redroid:14.0.0-latest'],
  runtimeMetadata: {
    runtimeKind: 'redroid',
    androidVersion: '14',
    architecture: null,
    gmsMode: 'none',
    signatureSpoofing: 'external_required'
  }
} satisfies Partial<ImageOnHost['image']>

const network = (
  overrides: Partial<PlatformNetworkDetails['network']> = {},
  inspect: Record<string, unknown> = {}
) => ({
  network: {
    id: 'network-id',
    shortId: 'network',
    name: 'media',
    driver: 'bridge',
    scope: 'local',
    subnets: ['172.24.0.0/16'],
    gateways: ['172.24.0.1'],
    createdAt: '2026-01-01T10:00:00Z',
    internal: false,
    attachable: false,
    ingress: false,
    labels: {},
    managed: false,
    containers: [],
    ...overrides
  },
  relatedContainers: [],
  inspect
})

/** The value beside a label of the overview. */
const fact = (label: string) => {
  const facts = within(screen.getByRole('region', { name: 'Details' }))
  const index = facts.getAllByRole('term').findIndex(term => term.textContent === label)
  return facts.getAllByRole('definition')[index]
}

describe('image page', () => {
  const show = (details: ImageOnHost, view: 'overview' | 'configuration' = 'overview') =>
    render(
      <RuntimeImagePageContent
        details={details}
        path={imagePath}
        view={view}
      />
    )

  it('sums the image up and links to its configuration', () => {
    show(
      image(
        { sharedSizeBytes: 512, repoTags: ['nginx:latest', 'nginx:1.29'], createdAt: '1970-01-01T00:00:00.000Z' },
        {
          Os: 'linux',
          Architecture: 'amd64',
          RootFS: { Layers: ['a', 'b'] },
          Config: {
            Env: ['PATH=/bin', 'TOKEN=swordfish'],
            ExposedPorts: { '1/tcp': {}, '2/tcp': {}, '3/tcp': {}, '4/tcp': {} }
          }
        }
      )
    )
    expect(fact('Size')).toHaveTextContent('shared with other images')
    expect(fact('Created')).toHaveTextContent('Not stated by the image')
    expect(fact('Platform')).toHaveTextContent('linux/amd64')
    expect(fact('Exposed ports')).toHaveTextContent('1/tcp, 2/tcp, 3/tcp and 1 more')
    for (const name of ['2 variables', '2 tags'])
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', `${imagePath}/configuration`)
    expect(screen.getByText('Nothing uses this image.')).toBeVisible()
  })

  it('leaves the shared size out while Docker has not worked it out', () => {
    show(image())
    expect(fact('Size')).toHaveTextContent('1.00 KB')
    expect(fact('Size')).not.toHaveTextContent(/shared|NaN/)
  })

  it('covers secrets of the environment and the command until they are asked for', () => {
    show(
      image({}, { Config: { Env: ['LANG=C', 'API_TOKEN=swordfish'], Cmd: ['serve', '--password=marlin'] } }),
      'configuration'
    )
    const environment = screen.getByRole('region', { name: 'Environment' })
    expect(environment).toHaveTextContent('LANG')
    expect(environment).not.toHaveTextContent('swordfish')
    fireEvent.click(within(environment).getByRole('switch', { name: 'Show secrets' }))
    expect(environment).toHaveTextContent('swordfish')

    const defaults = screen.getByRole('region', { name: 'Default container config' })
    expect(defaults).toHaveTextContent('serve --password=')
    expect(defaults).not.toHaveTextContent('marlin')
  })

  it('speaks of Android only for an Android image, and says where the facts are from', () => {
    const { unmount } = show(image(), 'configuration')
    expect(screen.queryByText(/Android|spoofing/i)).toBeNull()
    unmount()

    show(image({ ...redroid, runtimeMetadataSource: 'name' }), 'configuration')
    const android = screen.getByRole('region', { name: 'Android runtime' })
    expect(android).toHaveTextContent('Detected from the image name')
    expect(android).not.toHaveTextContent('Set in Rebroid')
  })
})

describe('network page', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
    return () => vi.unstubAllGlobals()
  })

  const show = (details: PlatformNetworkDetails, view: 'overview' | 'configuration' = 'overview') =>
    render(
      <RuntimeNetworkPageContent
        hostId='local'
        details={details}
        view={view}
      />
    )

  it('shows its addresses and draws nothing while it has no containers', () => {
    show(network({}, { Options: { 'com.docker.network.driver.mtu': '1450' } }))
    expect(fact('Subnet')).toHaveTextContent('172.24.0.0/16 · 65,534 usable')
    expect(fact('Gateway')).toHaveTextContent('172.24.0.1')
    expect(fact('Outbound traffic')).toHaveTextContent('Allowed')
    expect(screen.queryByRole('region', { name: 'Connections' })).toBeNull()
    expect(screen.getByText('No containers are attached to this network.')).toBeVisible()
    expect(screen.getByRole('link', { name: '1 option' })).toHaveAttribute(
      'href',
      '/admin/docker/networks/local/network-id/configuration'
    )
  })

  it.each([
    ['an internal network', { internal: true }],
    ['the network without networking', { driver: 'null', subnets: [], gateways: [] }]
  ])('knows no way out of %s', (_, overrides) => {
    show(network(overrides))
    expect(fact('Outbound traffic')).toHaveTextContent('Blocked')
  })

  it('keeps how it was created on the Configuration tab', () => {
    show(
      network({}, { Options: { 'com.docker.network.bridge.enable_icc': 'false', 'vpn.password': 'swordfish' } }),
      'configuration'
    )
    const settings = screen.getByRole('region', { name: 'Settings' })
    expect(settings).toHaveTextContent('Whole subnet')
    expect(settings).toHaveTextContent('Inter-container trafficBlocked')
    const options = screen.getByRole('region', { name: 'Driver options' })
    expect(options).not.toHaveTextContent('swordfish')
    expect(screen.getByRole('link', { name: 'Configuration' })).toHaveAttribute('aria-current', 'page')
  })
})
