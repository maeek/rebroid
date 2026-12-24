import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { startPlatformContainerAction } from '@/server/orchestrator/platform/container-actions'
import { ActionResultError, actionError, actionOk, type ActionResult } from '@/shared/actions/action-result'
import { RuntimeContainerDetail } from './runtime-container-detail'
import type { PlatformContainerDetails, PlatformContainerLog } from '@/shared/contracts/platform'
import type { ContainerResourceView } from '@/shared/model/container-resource-href'

const { details } = vi.hoisted(() => ({
  details: {
    container: {
      id: 'container-id',
      shortId: 'container',
      managed: true,
      orphaned: false,
      image: 'runtime:latest',
      imageId: 'image-id',
      command: 'boot',
      createdAt: '2026-01-01',
      state: 'exited',
      status: 'Exited',
      names: ['runtime'],
      applicationId: null as string | null,
      component: 'runtime',
      networks: ['private-network'],
      ports: [],
      labels: { component: 'runtime' }
    },
    inspect: { Name: 'runtime' },
    relatedImage: {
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
      containers: 1,
      runtimeMetadata: null,
      runtimeMetadataSource: null
    },
    relatedNetworks: [
      {
        id: 'network-id',
        shortId: 'network',
        name: 'private-network',
        driver: 'bridge',
        subnets: ['10.0.0.0/24'],
        scope: 'local',
        createdAt: null,
        internal: false,
        attachable: false,
        ingress: false,
        labels: {},
        managed: true,
        containers: ['container-id'],
        gateways: []
      }
    ]
  } satisfies PlatformContainerDetails
}))

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/admin/docker/containers/local/container-1',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() })
}))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  startPlatformContainerAction: vi.fn()
}))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({
  detachPlatformNetworkContainerAction: vi.fn()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  requestApplicationStartAction: vi.fn(),
  requestApplicationStopAction: vi.fn()
}))
vi.mock('./container-action-dialog', () => ({ ContainerActionDialog: () => null }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

describe('container resource details', () => {
  beforeEach(() => {
    details.container.state = 'exited'
    vi.mocked(getBff).mockReset()
    vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  })
  const summary = () => ({ container: details.container, startedAt: '2026-01-01' })
  const page = (view: ContainerResourceView = 'overview', hostId = 'local', hostName: string | null = null) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        {view === 'overview' || view === 'inspect' ? (
          <RuntimeContainerDetail
            hostId={hostId}
            hostName={hostName}
            view={view}
            details={details}
          />
        ) : (
          <RuntimeContainerDetail
            hostId={hostId}
            hostName={hostName}
            view={view}
            summary={summary()}
          />
        )}
      </QueryClientProvider>
    )

  it('explains why a Rebroid-managed container cannot be detached from its network', () => {
    page()
    fireEvent.click(screen.getByRole('button', { name: 'Detach from private-network' }))
    const dialog = screen.getByRole('dialog', { name: '“runtime” stays on “private-network”' })
    expect(dialog).toHaveTextContent('Rebroid manages this container and its networks')
    expect(within(dialog).getByRole('button', { name: 'Detach' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeEnabled()
  })

  it('explains a stopped container and links related resources in their panels', () => {
    page()
    expect(screen.queryByText('Live resources')).toBeNull()
    expect(screen.getByText('Container is exited')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(screen.getByRole('button', { name: 'More container actions' })).toBeEnabled()
    expect(
      within(screen.getByRole('region', { name: 'Runtime' })).getByRole('link', { name: 'runtime:latest' })
    ).toHaveAttribute('href', '/admin/docker/images/local/image-id')
    expect(
      within(screen.getByRole('region', { name: 'Network' })).getByRole('link', { name: 'private-network' })
    ).toHaveAttribute('href', '/admin/docker/networks/local/network-id')
    expect(within(screen.getByRole('region', { name: 'Labels' })).getByText('runtime')).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Filter keys and values' })).toBeNull()
    expect(screen.getByRole('link', { name: /Full Docker JSON/ })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/container-id/inspect'
    )
  })

  it('offers to copy the container command and counts its arguments', () => {
    page()
    expect(screen.getByRole('button', { name: 'Copy Container command' })).toBeVisible()
    expect(screen.getByText('Container command')).toHaveTextContent('0 arguments')
  })

  it('shows the inspect fields on the Inspect tab and the unchanged JSON one switch away', () => {
    page('inspect')
    expect(screen.getByRole('link', { name: 'Inspect' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Name')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Copy Name' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'JSON' }))
    expect(screen.getByRole('region', { name: 'Inspect JSON' })).toHaveTextContent('runtime')
  })

  it('starts a stopped platform container straight from the header', async () => {
    vi.mocked(startPlatformContainerAction).mockResolvedValue(actionOk({ id: 'container-id', started: true }))
    page()
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() =>
      expect(startPlatformContainerAction).toHaveBeenCalledWith({ hostId: 'local', id: 'container-id' })
    )
  })

  it('keeps Stop disabled for a container Docker cannot start', () => {
    details.container.state = 'dead'
    page()
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled()
  })

  it('sends a stopped device container to its device to start it', () => {
    details.container.applicationId = 'device-id'
    try {
      page()
      expect(screen.getByRole('link', { name: 'Start from machine page' })).toHaveAttribute(
        'href',
        '/machines/android/device-id'
      )
      expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    } finally {
      details.container.applicationId = null
    }
  })

  it('sends a stopped workspace container to the page of its workspace', () => {
    details.container.applicationId = 'workspace-id'
    Object.assign(details.container.labels, { 'com.rebroid.kind': 'container-workspace' })
    try {
      page()
      expect(screen.getByRole('link', { name: 'Start from machine page' })).toHaveAttribute(
        'href',
        '/machines/containers/workspace-id'
      )
    } finally {
      details.container.applicationId = null
      Reflect.deleteProperty(details.container.labels, 'com.rebroid.kind')
    }
  })

  it('offers Restart only for a running device runtime', () => {
    details.container.state = 'running'
    page()
    expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled()
  })

  it('restarts a running device runtime through its device', () => {
    details.container.state = 'running'
    details.container.applicationId = 'device-id'
    try {
      page()
      expect(screen.getByRole('button', { name: 'Restart' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled()
    } finally {
      details.container.applicationId = null
    }
  })

  it('shows live metrics for running containers', () => {
    details.container.state = 'running'
    page()
    expect(screen.getByText('Live resources')).toBeVisible()
    expect(getBff).toHaveBeenCalledWith(
      '/api/bff/platform/containers/container-id/stats?host=local',
      expect.any(AbortSignal)
    )
  })

  it.each(['logs', 'terminal'] as const)('does not fetch live stats on the %s tab', view => {
    details.container.state = 'running'
    page(view)
    expect(screen.queryByText('Live resources')).not.toBeInTheDocument()
    expect(getBff).not.toHaveBeenCalledWith(expect.stringMatching(/\/stats\?/), expect.anything())
  })

  it('opens logs in a dedicated linked destination', () => {
    page('logs')
    expect(screen.getByRole('region', { name: 'Logs' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Overview' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/container-id/logs'
    )
    expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps the container header and last available log tail through a failed read and retry', async () => {
    const initial = Promise.withResolvers<ActionResult<PlatformContainerLog>>()
    const log: PlatformContainerLog = {
      source: 'container',
      collectedAt: '2026-01-01',
      entries: [{ stream: 'stdout', timestamp: null, text: 'Ready to serve' }]
    }
    vi.mocked(getBff)
      .mockResolvedValueOnce(log)
      .mockRejectedValueOnce(
        new ActionResultError({ message: 'Docker unavailable', code: 'internal', requestId: 'docker-ref' })
      )
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RuntimeContainerDetail
          hostId='local'
          summary={summary()}
          view='logs'
          pendingLogs={initial.promise}
        />
      </QueryClientProvider>
    )

    expect(screen.getByRole('heading', { name: 'runtime' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled()
    initial.resolve(actionError({ message: 'Log tail too large', status: 413 }))
    expect(await screen.findByText('Container log tail exceeds the read limit')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('Ready to serve')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /^(Refresh|Updated)$/ }))
    expect(await screen.findByText(/Showing the last collected log tail/)).toBeVisible()
    expect(screen.getByText('Ready to serve')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'runtime' })).toBeVisible()
  })

  it('keeps every link and action of a container on its own host', async () => {
    vi.mocked(startPlatformContainerAction).mockResolvedValue(actionOk({ id: 'container-id', started: true }))
    page('overview', 'host-2', 'Server 2')
    expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/host-2/container-id/logs'
    )
    expect(
      within(screen.getByRole('region', { name: 'Runtime' })).getByRole('link', { name: 'runtime:latest' })
    ).toHaveAttribute('href', '/admin/docker/images/host-2/image-id')
    expect(
      within(screen.getByRole('region', { name: 'Network' })).getByRole('link', { name: 'private-network' })
    ).toHaveAttribute('href', '/admin/docker/networks/host-2/network-id')
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() =>
      expect(startPlatformContainerAction).toHaveBeenLastCalledWith({ hostId: 'host-2', id: 'container-id' })
    )
  })

  it('has no terminal for a container of another host', () => {
    page('overview', 'host-2', 'Server 2')
    expect(screen.getByRole('link', { name: 'Logs' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Terminal' })).toBeNull()
  })

  it('opens the Terminal tab and explains why an exited container has no terminal', () => {
    page('terminal')
    expect(screen.getByRole('link', { name: 'Terminal' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Terminal' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/container-id/terminal'
    )
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
    expect(screen.getByText('Container must be running to open a terminal.')).toBeVisible()
  })
})
