import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { removePlatformContainersAction } from '@/server/orchestrator/platform/container-actions'
import { removePlatformImagesAction } from '@/server/orchestrator/platform/image-actions'
import { removePlatformNetworksAction } from '@/server/orchestrator/platform/network-actions'
import { removePlatformVolumesAction } from '@/server/orchestrator/platform/volume-actions'
import { actionOk } from '@/shared/actions/action-result'
import { RuntimeContainersSection } from './runtime-containers-section'
import {
  RuntimeContainerFilters,
  RuntimeImageFilters,
  RuntimeNetworkFilters,
  RuntimeVolumeFilters
} from './runtime-grid-filter-controls'
import { RuntimeImagesSection } from './runtime-images-section'
import { RuntimeNetworksSection } from './runtime-networks-section'
import { RuntimeVolumesSection } from './runtime-volumes-section'
import type {
  DockerHostsRead,
  PlatformContainer,
  PlatformInventoryImage,
  PlatformNetwork,
  PlatformVolume
} from '@/shared/contracts/platform'

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  killPlatformContainerAction: vi.fn(),
  pausePlatformContainerAction: vi.fn(),
  renamePlatformContainerAction: vi.fn(),
  unpausePlatformContainerAction: vi.fn(),
  restartPlatformContainerAction: vi.fn(),
  restartPlatformContainersAction: vi.fn(),
  removePlatformContainerAction: vi.fn(),
  removePlatformContainersAction: vi.fn(),
  startPlatformContainerAction: vi.fn(),
  startPlatformContainersAction: vi.fn(),
  stopPlatformContainerAction: vi.fn(),
  stopPlatformContainersAction: vi.fn()
}))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({
  pullPlatformImageAction: vi.fn(),
  removePlatformImagesAction: vi.fn()
}))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({ removePlatformNetworksAction: vi.fn() }))
vi.mock('@/server/orchestrator/platform/volume-actions', () => ({
  cancelPlatformVolumeSizeMeasurementAction: vi.fn(),
  measurePlatformVolumeSizesAction: vi.fn(),
  removePlatformVolumesAction: vi.fn()
}))

const local = { id: 'local', name: 'This host' }
const attic = { id: '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', name: 'Attic' }
const oneHost: DockerHostsRead = { hosts: [local], unavailableHosts: [] }
const twoHosts: DockerHostsRead = { hosts: [local, attic], unavailableHosts: [] }
const atticAway: DockerHostsRead = { hosts: [local, attic], unavailableHosts: [{ ...attic, reason: null }] }

/** The same resource once on every host that answers. */
const onEachHost = <Row,>({ hosts, unavailableHosts }: DockerHostsRead, row: Row) =>
  hosts
    .filter(({ id }) => !unavailableHosts.some(host => host.id === id))
    .map(host => ({ ...row, hostId: host.id, hostName: host.name }))

const container: PlatformContainer = {
  id: 'shared',
  shortId: 'shared',
  names: ['shared'],
  state: 'exited',
  managed: true,
  orphaned: false,
  applicationId: null,
  component: null,
  image: 'alpine:3',
  imageId: 'sha256:alpine',
  command: 'sh',
  createdAt: '2026-12-01T10:00:00.000Z',
  status: 'Exited',
  labels: {},
  ports: [],
  networks: []
}
const image: PlatformInventoryImage = {
  id: 'shared',
  shortId: 'shared',
  repoTags: ['shared'],
  repoDigests: [],
  sizeBytes: 1,
  sharedSizeBytes: 0,
  virtualSizeBytes: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  labels: {},
  managed: true,
  containers: 0,
  runtimeMetadata: null,
  runtimeMetadataSource: null,
  applications: [],
  update: null,
  updateReference: null,
  updateCheckedAt: null
}
const network: PlatformNetwork = {
  id: 'shared',
  shortId: 'shared',
  name: 'shared',
  driver: 'bridge',
  scope: 'local',
  createdAt: null,
  internal: false,
  attachable: false,
  ingress: false,
  labels: {},
  managed: true,
  containers: [],
  subnets: [],
  gateways: []
}
const volume: PlatformVolume = {
  name: 'shared',
  driver: 'local',
  scope: 'local',
  createdAt: null,
  labels: {},
  managed: false,
  applicationId: null,
  profile: null,
  orphaned: false,
  containers: [],
  size: { volumeName: 'shared', bytes: 1, measuredAt: '2026-12-01T10:00:00.000Z', state: 'measured', failure: null }
}

const containersGrid = (read: DockerHostsRead) => ({
  ...read,
  items: onEachHost(read, container),
  orphanedCount: 0,
  facets: { states: [], projects: [], applications: [], images: [], networks: [], updates: [] }
})
const imagesGrid = (read: DockerHostsRead) => ({
  ...read,
  items: onEachHost(read, image),
  facets: { android: false, androidVersions: [], architectures: [] }
})
const networksGrid = (read: DockerHostsRead) => ({
  ...read,
  items: onEachHost(read, network),
  facets: { drivers: [], scopes: [] }
})
const volumesGrid = (read: DockerHostsRead) => ({
  ...read,
  items: onEachHost(read, volume),
  summary: { orphanedCount: 0, orphanedBytes: 0, measuringCount: 0 },
  facets: { drivers: [], applications: [], applicationNames: {} }
})

type Shown = { read: DockerHostsRead; host?: string; empty?: boolean }
const noPulls = { pulls: [], phases: new Map(), request: vi.fn(), pull: vi.fn(), dismiss: vi.fn() }
const rows = <Row,>(items: Row[], empty = false) => (empty ? [] : items)

const lists = [
  {
    kind: 'containers',
    hidden: 'Their containers are not shown.',
    hiddenOnFilter: 'Its containers are not shown.',
    remove: removePlatformContainersAction,
    removeTitle: 'Remove 1 container?',
    list: ({ read, host, empty }: Shown) => {
      const grid = containersGrid(read)
      return (
        <RuntimeContainersSection
          grid={{ ...grid, items: rows(grid.items, empty) }}
          gridQuery={{ ownership: 'all', host }}
        />
      )
    },
    filters: (read: DockerHostsRead, onUpdate: (patch: object) => void) => (
      <RuntimeContainerFilters
        page={containersGrid(read)}
        query={{}}
        onUpdate={onUpdate}
      />
    )
  },
  {
    kind: 'images',
    hidden: 'Their images are not shown.',
    hiddenOnFilter: 'Its images are not shown.',
    remove: removePlatformImagesAction,
    removeTitle: 'Remove “shared · Attic”?',
    list: ({ read, host, empty }: Shown) => {
      const grid = imagesGrid(read)
      return (
        <RuntimeImagesSection
          grid={{ ...grid, items: rows(grid.items, empty) }}
          gridQuery={{ ownership: 'all', host }}
          pulls={noPulls}
        />
      )
    },
    filters: (read: DockerHostsRead, onUpdate: (patch: object) => void) => (
      <RuntimeImageFilters
        page={imagesGrid(read)}
        query={{}}
        onUpdate={onUpdate}
      />
    )
  },
  {
    kind: 'networks',
    hidden: 'Their networks are not shown.',
    hiddenOnFilter: 'Its networks are not shown.',
    remove: removePlatformNetworksAction,
    removeTitle: 'Remove “shared · Attic”?',
    list: ({ read, host, empty }: Shown) => {
      const grid = networksGrid(read)
      return (
        <RuntimeNetworksSection
          grid={{ ...grid, items: rows(grid.items, empty) }}
          gridQuery={{ ownership: 'all', host }}
        />
      )
    },
    filters: (read: DockerHostsRead, onUpdate: (patch: object) => void) => (
      <RuntimeNetworkFilters
        page={networksGrid(read)}
        query={{}}
        onUpdate={onUpdate}
      />
    )
  },
  {
    kind: 'volumes',
    hidden: 'Their volumes are not shown.',
    hiddenOnFilter: 'Its volumes are not shown.',
    remove: removePlatformVolumesAction,
    removeTitle: 'Remove “shared · Attic”?',
    list: ({ read, host, empty }: Shown) => {
      const grid = volumesGrid(read)
      return (
        <RuntimeVolumesSection
          grid={{ ...grid, items: rows(grid.items, empty) }}
          gridQuery={{ ownership: 'all', host }}
        />
      )
    },
    filters: (read: DockerHostsRead, onUpdate: (patch: object) => void) => (
      <RuntimeVolumeFilters
        page={volumesGrid(read)}
        query={{}}
        onUpdate={onUpdate}
      />
    )
  }
]

beforeEach(() => {
  vi.clearAllMocks()
})

describe.each(lists)(
  'the hosts in the list of $kind',
  ({ kind, hidden, hiddenOnFilter, remove, removeTitle, list, filters }) => {
    it('shows neither a host nor a notice with one host', () => {
      render(list({ read: oneHost }))
      expect(screen.getByRole('link', { name: 'shared' })).toHaveAttribute('href', `/admin/docker/${kind}/local/shared`)
      expect(screen.queryByRole('columnheader', { name: 'Agent' })).toBeNull()
      expect(screen.queryByText('This host')).toBeNull()
      expect(screen.queryByText(/do not answer/)).toBeNull()
    })

    it('names the host of each row with two hosts, in one list', () => {
      render(list({ read: twoHosts }))
      const headers = screen.getAllByRole('columnheader').map(header => header.textContent)
      expect(headers.filter(header => header === 'Agent')).toHaveLength(1)
      expect(
        within(screen.getByRole('row', { name: /This host/ })).getByRole('link', { name: 'shared' })
      ).toHaveAttribute('href', `/admin/docker/${kind}/local/shared`)
      expect(within(screen.getByRole('row', { name: /Attic/ })).getByRole('link', { name: 'shared' })).toHaveAttribute(
        'href',
        `/admin/docker/${kind}/${attic.id}/shared`
      )
      expect(screen.queryByText(/do not answer/)).toBeNull()
    })

    it('selects and removes only the chosen one of two equal ids', async () => {
      vi.mocked(remove).mockResolvedValue(actionOk([actionOk({ id: 'shared', removed: true })]))
      render(list({ read: twoHosts }))

      fireEvent.click(within(screen.getByRole('row', { name: /Attic/ })).getByRole('checkbox'))
      expect(within(screen.getByRole('row', { name: /This host/ })).getByRole('checkbox')).not.toBeChecked()

      fireEvent.click(screen.getByRole('button', { name: /^Remove( selected)?$/ }))
      const dialog = await screen.findByRole('dialog', { name: removeTitle })
      fireEvent.click(within(dialog).getByRole('button', { name: /^Remove/ }))
      await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith([{ hostId: attic.id, id: 'shared' }]))
    })

    it('names the hosts that do not answer', () => {
      render(list({ read: atticAway }))
      expect(screen.getByText('Some agents do not answer: Attic.')).toBeVisible()
      expect(screen.getByText(hidden)).toBeVisible()
    })

    it('names the filtered host that does not answer instead of calling the list empty', () => {
      render(list({ read: atticAway, host: attic.id, empty: true }))
      expect(screen.getByRole('heading', { name: 'Attic does not answer' })).toBeVisible()
      expect(screen.getByText(hiddenOnFilter)).toBeVisible()

      fireEvent.click(screen.getByRole('button', { name: 'Show all agents' }))
      expect(router.replace).toHaveBeenCalledWith(`/admin/docker/${kind}`, { scroll: false })
    })

    it('filters by host only with more than one', () => {
      const onUpdate = vi.fn()
      const { rerender } = render(filters(oneHost, onUpdate))
      expect(screen.queryByRole('combobox', { name: 'Agent' })).toBeNull()

      rerender(filters(twoHosts, onUpdate))
      fireEvent.click(screen.getByRole('combobox', { name: 'Agent' }))
      const option = screen.getByRole('option', { name: 'Attic' })
      fireEvent.pointerDown(option, { pointerType: 'mouse' })
      fireEvent.click(option)
      expect(onUpdate).toHaveBeenCalledExactlyOnceWith({ host: attic.id })
    })
  }
)
