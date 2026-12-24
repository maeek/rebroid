import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { pullPlatformImageAction, removePlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import {
  detachPlatformNetworkContainerAction,
  removePlatformNetworkAction
} from '@/server/orchestrator/platform/network-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { RuntimeImageDetail } from './runtime-image-detail'
import { RuntimeNetworkDetail } from './runtime-network-detail'
import type { PlatformContainer, PlatformImageDetails, PlatformNetworkDetails } from '@/shared/contracts/platform'

const { refresh, replace } = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/'),
  useRouter: () => ({ push: vi.fn(), refresh, replace })
}))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({
  pullPlatformImageAction: vi.fn(),
  removePlatformImageAction: vi.fn()
}))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({
  detachPlatformNetworkContainerAction: vi.fn(),
  removePlatformNetworkAction: vi.fn()
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const imageDetails: PlatformImageDetails & { hostId: string } = {
  hostId: 'local',
  image: {
    id: 'image-id',
    shortId: 'image',
    repoTags: ['runtime:latest'],
    repoDigests: [],
    sizeBytes: 1024,
    sharedSizeBytes: 0,
    virtualSizeBytes: 1024,
    createdAt: '2026-01-01',
    labels: {},
    managed: true,
    containers: 0,
    runtimeMetadata: null,
    runtimeMetadataSource: null,
    applications: []
  },
  relatedContainers: [],
  inspect: {}
}
const networkDetails: PlatformNetworkDetails = {
  network: {
    id: 'network-id',
    shortId: 'network',
    name: 'Private network',
    driver: 'bridge',
    scope: 'local',
    subnets: [],
    gateways: [],
    createdAt: null,
    internal: false,
    attachable: false,
    ingress: false,
    labels: {},
    managed: true,
    containers: []
  },
  relatedContainers: [],
  inspect: {}
}

describe('runtime resource header actions', () => {
  beforeEach(() => {
    // The connections diagram of a network with containers measures its container.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
  })

  afterEach(() => vi.unstubAllGlobals())

  it('places image removal beside its heading and opens confirmation before mutating', () => {
    render(<RuntimeImageDetail details={imageDetails} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('runtime:latest')
    expect(within(screen.getByRole('region', { name: 'Image' })).queryByRole('button', { name: 'Remove' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.getByRole('dialog', { name: 'Remove “runtime:latest”?' })).toBeVisible()
    expect(removePlatformImageAction).not.toHaveBeenCalled()
  })

  it('leaves the shared size out while Docker has not worked it out', () => {
    const { rerender } = render(<RuntimeImageDetail details={imageDetails} />)
    const panel = screen.getByRole('region', { name: 'Image' })
    expect(panel).toHaveTextContent(/virtual .+ · .+ shared/)
    rerender(
      <RuntimeImageDetail details={{ ...imageDetails, image: { ...imageDetails.image, sharedSizeBytes: -1 } }} />
    )
    expect(panel).toHaveTextContent(/virtual /)
    expect(panel).not.toHaveTextContent(/shared|NaN/)
  })

  it.each([
    ['container-workspace', '/machines/containers/one'],
    ['android', '/machines/android/one']
  ])('links the network of a machine of kind %s to its page', (kind, href) => {
    const labels = { 'com.rebroid.application-id': 'one', 'com.rebroid.kind': kind }
    render(
      <RuntimeNetworkDetail
        hostId='local'
        details={{ ...networkDetails, network: { ...networkDetails.network, labels } }}
      />
    )
    expect(screen.getByRole('link', { name: 'one' })).toHaveAttribute('href', href)
  })

  it('reports pending and failed pulls and follows the tag after a confirmed retry', async () => {
    const reference = 'registry.example:5000/team/runtime:v1'
    const pull = Promise.withResolvers<Awaited<ReturnType<typeof pullPlatformImageAction>>>()
    vi.mocked(pullPlatformImageAction)
      .mockReturnValueOnce(pull.promise)
      .mockResolvedValueOnce(actionOk({ id: 'job', image: reference, hostId: 'local', phase: 'queued' }))
    vi.mocked(getBff).mockResolvedValueOnce({ id: 'job', image: reference, phase: 'pulled' })
    render(
      <RuntimeImageDetail details={{ ...imageDetails, image: { ...imageDetails.image, repoTags: [reference] } }} />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Pull again' }))
    expect(pullPlatformImageAction).toHaveBeenCalledWith('from-reference', reference, 'local')
    const pending = screen.getByRole('button', { name: 'Requesting download…' })
    expect(pending).toHaveAttribute('aria-busy', 'true')
    expect(pending).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()
    expect(replace).not.toHaveBeenCalled()

    pull.resolve(actionError({ message: 'The registry rejected the pull.', requestId: 'pull-request' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Request ID pull-request')
    expect(replace).not.toHaveBeenCalled()

    fireEvent.click(await screen.findByRole('button', { name: 'Pull again' }))
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(`/admin/docker/images/local/${encodeURIComponent(reference)}`)
    )
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps a running pull while the section changes and stays in that section afterwards', async () => {
    const image = '/admin/docker/images/local/image-id'
    const open = (pathname: string) => {
      window.history.replaceState(null, '', pathname)
      vi.mocked(usePathname).mockReturnValue(pathname)
    }
    const pulled = Promise.withResolvers<unknown>()
    vi.mocked(pullPlatformImageAction).mockResolvedValueOnce(
      actionOk({ id: 'job', image: 'runtime:latest', hostId: 'local', phase: 'queued' })
    )
    vi.mocked(getBff).mockReturnValueOnce(pulled.promise)
    replace.mockClear()
    open(image)
    const { rerender } = render(<RuntimeImageDetail details={imageDetails} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pull again' }))
    await waitFor(() => expect(getBff).toHaveBeenCalledWith('/api/bff/platform/image-pulls/job', expect.anything()))

    open(`${image}/inspect`)
    rerender(<RuntimeImageDetail details={imageDetails} />)
    expect(screen.getByRole('link', { name: 'Inspect' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', image)
    expect(screen.queryByRole('button', { name: 'Pull again' })).toBeNull()

    pulled.resolve({ id: 'job', image: 'runtime:latest', phase: 'pulled' })
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/docker/images/local/runtime%3Alatest/inspect'))
    open('/')
  })

  it('shows the devices configured to run an image whose containers were removed', () => {
    render(
      <RuntimeImageDetail
        details={{ ...imageDetails, image: { ...imageDetails.image, applications: [{ id: 'app 1', name: 'Signal' }] } }}
      />
    )

    expect(screen.getByText('· In use · 1 device')).toBeVisible()
    const usedBy = screen.getByRole('region', { name: 'Used by' })
    expect(within(usedBy).getByRole('link', { name: /Signal/ })).toHaveAttribute('href', '/machines/android/app%201')
    expect(within(usedBy).queryByText('No device or local container uses this image.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('1 device is configured to run it')
  })

  it('keeps an image of another host on that host and says nothing about Android', async () => {
    const hostId = '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'
    vi.mocked(pullPlatformImageAction).mockResolvedValueOnce(actionError({ message: 'The host refused the pull.' }))
    vi.mocked(removePlatformImageAction).mockResolvedValueOnce(actionOk({ id: 'image-id', removed: true }))
    render(
      <RuntimeImageDetail
        hostName='Lab'
        details={{ ...imageDetails, hostId, image: { ...imageDetails.image, repoTags: ['redroid/redroid:14'] } }}
      />
    )

    expect(screen.getAllByText('redroid/redroid:14 · Lab')[0]).toBeInTheDocument()
    expect(screen.queryByText('Android runtime')).toBeNull()
    expect(screen.queryByText('Redroid')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Pull again' }))
    await screen.findByRole('alert')
    expect(pullPlatformImageAction).toHaveBeenLastCalledWith('from-reference', 'redroid/redroid:14', hostId)

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove image' }))
    await waitFor(() => expect(removePlatformImageAction).toHaveBeenLastCalledWith({ hostId, id: 'image-id' }))
  })

  it('disables pulling a local image without a registry reference', () => {
    render(<RuntimeImageDetail details={{ ...imageDetails, image: { ...imageDetails.image, repoTags: [] } }} />)

    expect(screen.getByRole('button', { name: 'Pull again' })).toBeDisabled()
    expect(screen.getByText('This image has no registry tag or digest.')).toBeVisible()
  })

  it('places network removal in its header and keeps the confirmation step', () => {
    render(
      <RuntimeNetworkDetail
        hostId='local'
        details={networkDetails}
      />
    )
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Private network')
    expect(within(screen.getByRole('region', { name: 'Network' })).queryByRole('button', { name: 'Remove' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.getByRole('dialog', { name: 'Remove “Private network”?' })).toBeVisible()
    expect(removePlatformNetworkAction).not.toHaveBeenCalled()
  })

  it('removes a network on its own host and links to no device of another Rebroid', async () => {
    vi.mocked(removePlatformNetworkAction).mockResolvedValueOnce(actionOk({ id: 'network-id', removed: true }))
    const network = { ...networkDetails.network, labels: { 'com.rebroid.application-id': 'device-id' } }
    render(
      <RuntimeNetworkDetail
        hostId='host-2'
        details={{ ...networkDetails, network }}
      />
    )
    for (const link of screen.getAllByRole('link')) {
      expect(link.getAttribute('href')).not.toContain('/machines/android/')
    }
    expect(screen.getByRole('link', { name: 'Inspect' })).toHaveAttribute(
      'href',
      '/admin/docker/networks/host-2/network-id/inspect'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove network' }))
    await waitFor(() =>
      expect(removePlatformNetworkAction).toHaveBeenCalledExactlyOnceWith({ hostId: 'host-2', id: 'network-id' })
    )
  })

  it('keeps network removal disabled while containers are attached', () => {
    render(
      <RuntimeNetworkDetail
        hostId='local'
        details={{ ...networkDetails, network: { ...networkDetails.network, containers: ['container-id'] } }}
      />
    )
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove' })).toHaveAccessibleDescription(
      'Detach 1 container to remove this network'
    )
  })

  it('detaches an attached container from its row menu after confirmation', async () => {
    const attached: PlatformContainer = {
      id: 'container-id',
      shortId: 'container',
      names: ['jellyfin'],
      image: 'jellyfin/jellyfin:latest',
      imageId: 'image-id',
      command: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      state: 'running',
      status: 'Up 2 hours',
      labels: {},
      managed: false,
      orphaned: false,
      applicationId: null,
      component: null,
      ports: [],
      networks: ['Private network', 'bridge']
    }
    vi.mocked(detachPlatformNetworkContainerAction).mockResolvedValueOnce(
      actionOk({ networkId: 'network-id', containerId: 'container-id', detached: true })
    )
    render(
      <RuntimeNetworkDetail
        hostId='host-2'
        details={{
          ...networkDetails,
          network: { ...networkDetails.network, managed: false, containers: ['container-id'] },
          relatedContainers: [attached]
        }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open row actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Detach from network' }))
    const dialog = screen.getByRole('dialog', { name: 'Detach “jellyfin” from “Private network”?' })
    expect(dialog).toHaveTextContent('Processes inside keep running')
    expect(dialog).toHaveTextContent('can be removed afterwards')
    expect(detachPlatformNetworkContainerAction).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Detach' }))
    await waitFor(() =>
      expect(detachPlatformNetworkContainerAction).toHaveBeenCalledWith(
        { hostId: 'host-2', id: 'network-id' },
        'container-id'
      )
    )
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })
})
