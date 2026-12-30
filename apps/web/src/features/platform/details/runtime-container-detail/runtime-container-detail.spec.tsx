import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { startPlatformContainerAction } from '@/server/orchestrator/platform/container-actions'
import { ActionResultError, actionOk } from '@/shared/actions/action-result'
import { containerResourceHref, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { RuntimeContainerDetail } from './runtime-container-detail'
import type { PlatformContainerDetails, PlatformContainerLog } from '@/shared/contracts/platform'

const { details, route } = vi.hoisted(() => {
  const refresh = vi.fn()
  return {
    route: { pathname: '', refresh, router: { refresh, push: vi.fn() } },
    details: {
      container: {
        id: 'container-id',
        shortId: 'container',
        managed: true as boolean,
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
      access: null,
      inspect: { Name: 'runtime' } as Record<string, unknown>,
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
  }
})

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => route.pathname,
  useRouter: () => route.router
}))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  killPlatformContainerAction: vi.fn(),
  pausePlatformContainerAction: vi.fn(),
  renamePlatformContainerAction: vi.fn(),
  unpausePlatformContainerAction: vi.fn(),
  removePlatformContainerAction: vi.fn(),
  restartPlatformContainerAction: vi.fn(),
  stopPlatformContainerAction: vi.fn(),
  startPlatformContainerAction: vi.fn(),
  startPlatformContainersAction: vi.fn(),
  removePlatformContainersAction: vi.fn(),
  restartPlatformContainersAction: vi.fn(),
  stopPlatformContainersAction: vi.fn()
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
    details.inspect = { Name: 'runtime' }
    route.refresh.mockClear()
    vi.mocked(getBff).mockReset()
    vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
  })
  const page = (
    view: ContainerResourceView = 'overview',
    hostId = 'local',
    hostName: string | null = null,
    shown: PlatformContainerDetails = details
  ) => {
    route.pathname = containerResourceHref({ hostId, id: 'container-id' }, view)
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <RuntimeContainerDetail
          hostId={hostId}
          hostName={{ value: hostName }}
          details={shown}
          canOpenTerminal={hostId === 'local'}
        />
      </QueryClientProvider>
    )
  }

  it('explains why a Rebroid-managed container cannot be detached from its network', () => {
    page('networks')
    expect(screen.queryByRole('button', { name: 'Connect to a network' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Detach from private-network' }))
    const dialog = screen.getByRole('dialog', { name: '“runtime” stays on “private-network”' })
    expect(dialog).toHaveTextContent('Rebroid manages this container and its networks')
    expect(within(dialog).getByRole('button', { name: 'Detach' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeEnabled()
  })

  it.each([
    ['bridge', true, null],
    ['host', false, 'It uses the network of its host directly, so it cannot join another one.'],
    ['none', false, 'It was created without a network, so it cannot join one.'],
    ['container:vpn', false, null]
  ])('offers to connect a container with network mode %s: %s', (NetworkMode, offered, reason) => {
    details.container.managed = false
    details.inspect = { HostConfig: { NetworkMode } }
    page('networks')
    expect(screen.queryAllByRole('button', { name: 'Connect to a network' })).toHaveLength(offered ? 1 : 0)
    if (reason) expect(screen.getByText(reason)).toBeVisible()
    details.container.managed = true
  })

  it('explains a stopped container and links what belongs to it', () => {
    details.inspect = { State: { FinishedAt: '2026-01-02T10:00:00Z', ExitCode: 137, OOMKilled: true } }
    page()
    expect(screen.queryByText('Live resources')).toBeNull()
    expect(screen.getByText('Container is exited')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(screen.getByRole('button', { name: 'More container actions' })).toBeEnabled()
    const facts = within(screen.getByRole('region', { name: 'Details' }))
    expect(facts.getByText('137')).toBeVisible()
    expect(facts.getByText('Ran out of memory')).toBeVisible()
    expect(facts.getByRole('link', { name: 'runtime:latest' })).toHaveAttribute(
      'href',
      '/admin/docker/images/local/image-id'
    )
    expect(facts.getByRole('link', { name: '1 network' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/container-id/networks'
    )
    expect(facts.getByRole('link', { name: 'No mounts' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/container-id/storage'
    )
    expect(screen.queryByText('Component')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Health' })).toBeNull()
  })

  it('explains an unhealthy container with the output of its latest failed check', () => {
    details.container.state = 'running'
    details.inspect = {
      State: {
        Status: 'running',
        Health: {
          Status: 'unhealthy',
          FailingStreak: 4,
          Log: [
            { Start: '2026-01-02T10:00:00Z', End: '2026-01-02T10:00:01Z', ExitCode: 1, Output: 'older failure' },
            {
              Start: '2026-01-02T10:01:00Z',
              End: '2026-01-02T10:01:01Z',
              ExitCode: 1,
              Output: 'token: hunter2 refused'
            }
          ]
        }
      },
      Config: { Healthcheck: { Test: ['CMD', 'check', '--password=hunter2'], Interval: 30e9, Retries: 3 } }
    }
    const { container } = page()
    const health = within(screen.getByRole('region', { name: 'Health' }))
    expect(health.getByText('Unhealthy')).toBeVisible()
    expect(health.getByText(/The last 4 checks failed/)).toBeVisible()
    expect(health.getByText('4 of 3')).toBeVisible()
    expect(health.getByText(/refused/)).toBeVisible()
    expect(health.getByText('older failure')).not.toBeVisible()
    expect(container.innerHTML).not.toContain('hunter2')
    fireEvent.click(health.getByRole('button', { name: 'Show Check command' }))
    expect(health.getByText('check --password=hunter2')).toBeVisible()
  })

  it('lists the networks with their addresses and other names', () => {
    details.inspect = {
      NetworkSettings: {
        Networks: {
          'private-network': {
            IPAddress: '10.0.0.4',
            IPPrefixLen: 24,
            GlobalIPv6Address: 'fd00::4',
            GlobalIPv6PrefixLen: 64,
            Aliases: ['web'],
            IPAMConfig: { IPv4Address: '10.0.0.4' }
          }
        }
      }
    }
    page('networks')
    const connections = within(screen.getByRole('region', { name: 'Connections' }))
    expect(connections.getByRole('heading', { name: 'private-network' })).toBeVisible()
    expect(connections.getAllByText('10.0.0.4/24').length).toBeGreaterThan(0)
    expect(connections.getByText('· fixed')).toBeVisible()
    expect(connections.getByText('fd00::4/64')).toBeVisible()
    expect(connections.getByText('web')).toBeVisible()
  })

  it('names the container whose network this one uses', () => {
    const { relatedNetworks } = details
    const { networks } = details.container
    Object.assign(details, { relatedNetworks: [] })
    Object.assign(details.container, { networks: [] })
    details.inspect = { HostConfig: { NetworkMode: `container:${'b'.repeat(64)}` } }
    try {
      page('networks')
      expect(screen.getByRole('link', { name: 'b'.repeat(12) })).toHaveAttribute(
        'href',
        `/admin/docker/containers/local/${'b'.repeat(64)}/networks`
      )
    } finally {
      Object.assign(details, { relatedNetworks })
      Object.assign(details.container, { networks })
    }
  })

  it('lists the mounts and links the volumes', () => {
    details.inspect = {
      Mounts: [
        { Type: 'volume', Name: 'media', Destination: '/media', Driver: 'local', RW: true },
        { Type: 'bind', Source: '/etc/app', Destination: '/config', RW: false }
      ],
      HostConfig: { Tmpfs: { '/run': '' } }
    }
    page('storage', 'host-2', 'Server 2')
    const storage = within(screen.getByRole('region', { name: 'Storage' }))
    expect(storage.getByRole('link', { name: 'media' })).toHaveAttribute('href', '/admin/docker/volumes/host-2/media')
    expect(storage.getByText('/etc/app')).toBeVisible()
    expect(storage.getByText('Read only')).toBeVisible()
    expect(storage.getByText('/run')).toBeVisible()
  })

  it('covers secrets of the configuration until they are asked for, and copies them all the same', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    details.inspect = {
      Config: {
        Cmd: ['serve', '--password=hunter2'],
        Env: ['DB_PASSWORD=hunter2', 'API_KEY=second', 'SESSION_SECRET=(hidden)', 'TZ=UTC']
      },
      HostConfig: { CapAdd: ['NET_ADMIN'] }
    }
    const { container } = page('configuration')
    expect(container.innerHTML).not.toContain('hunter2')
    expect(screen.getByText('UTC')).toBeVisible()
    expect(screen.getByText('NET_ADMIN')).toBeVisible()
    const environment = within(screen.getByRole('region', { name: 'Environment' }))
    expect(environment.getByText('Hidden by Rebroid')).toBeVisible()
    expect(environment.queryByRole('button', { name: 'Copy SESSION_SECRET' })).toBeNull()
    fireEvent.click(environment.getByRole('button', { name: 'Copy DB_PASSWORD' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('hunter2'))

    fireEvent.click(environment.getByRole('button', { name: 'Show DB_PASSWORD' }))
    expect(environment.getByText('hunter2')).toBeVisible()
    expect(environment.queryByText('second')).toBeNull()
    fireEvent.click(environment.getByRole('switch', { name: 'Show secrets' }))
    expect(environment.getByText('second')).toBeVisible()
    fireEvent.click(environment.getByRole('switch', { name: 'Show secrets' }))
    expect(environment.queryByText('hunter2')).toBeNull()
    expect(environment.queryByText('second')).toBeNull()
  })

  it('offers to copy the command and counts its arguments', () => {
    details.inspect = { Config: { Cmd: ['boot', '--fast'] } }
    page('configuration')
    expect(screen.getByRole('button', { name: 'Copy Command' })).toBeVisible()
    expect(screen.getByText('· 1 argument', { normalizer: text => text.trim() })).toBeVisible()
    expect(within(screen.getByRole('region', { name: 'Labels' })).getByText('runtime')).toBeVisible()
    expect(screen.getByText('container-id')).toBeVisible()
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

  it('offers neither Stop nor Remove for one of Rebroid’s own services', () => {
    const service = { ...details.container, state: 'running', managed: false, applicationId: null, component: null }
    const access = { ownService: true, hostAccess: null }
    page('overview', 'local', null, { ...details, container: service, access })
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'More container actions' })).toBeNull()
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
    const log: PlatformContainerLog = {
      source: 'container',
      collectedAt: '2026-01-01',
      entries: [{ stream: 'stdout', timestamp: null, text: 'Ready to serve' }]
    }
    vi.mocked(getBff)
      .mockRejectedValueOnce(
        new ActionResultError({ message: 'Too large', status: 413, code: 'internal', requestId: 'log-ref' })
      )
      .mockResolvedValueOnce(log)
      .mockRejectedValueOnce(
        new ActionResultError({ message: 'Docker unavailable', code: 'internal', requestId: 'docker-ref' })
      )
    page('logs')

    expect(screen.getByRole('heading', { name: 'runtime' })).toBeVisible()
    expect(await screen.findByText('Container log tail exceeds the read limit')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('Ready to serve')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /^(Refresh|Updated)$/ }))
    expect(await screen.findByText(/Showing the last collected log tail/)).toBeVisible()
    expect(screen.getByText('Ready to serve')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'runtime' })).toBeVisible()
  })

  it('changes the section at once and reads the page again behind it', () => {
    const { rerender } = page()
    route.pathname = '/admin/docker/containers/local/container-id/inspect'
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <RuntimeContainerDetail
          hostId='local'
          details={details}
        />
      </QueryClientProvider>
    )
    expect(screen.getByRole('link', { name: 'Inspect' })).toHaveAttribute('aria-current', 'page')
    expect(route.refresh).toHaveBeenCalledOnce()
  })

  it('lists the processes, the busiest first, and names the columns it knows', async () => {
    details.container.state = 'running'
    vi.mocked(getBff).mockResolvedValue({
      titles: ['PID', 'USER', '%CPU', 'ELAPSED', 'TTY', 'COMMAND'],
      processes: [
        ['10', 'root', '0.1', '01:02:03', '?', 'nginx: master'],
        ['22', 'www', '12.5', '05:00', '?', 'nginx: worker']
      ]
    })
    page('processes')
    expect(await screen.findByText('nginx: worker')).toBeVisible()
    expect(getBff).toHaveBeenCalledWith(
      '/api/bff/platform/containers/container-id/processes?host=local',
      expect.any(AbortSignal)
    )
    const rows = screen.getAllByRole('row').filter(row => row.hasAttribute('data-grid-row-index'))
    expect(rows.map(row => within(row).getAllByRole('cell')[0]?.textContent)).toEqual([
      'nginx: worker',
      'nginx: master'
    ])
    expect(screen.getByRole('columnheader', { name: /^Running for/ })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: /^TTY/ })).toBeVisible()
    expect(screen.getByText('1h 2m')).toBeVisible()
  })

  it('holds the processes still while they are paused', async () => {
    details.container.state = 'running'
    vi.mocked(getBff).mockResolvedValue({ titles: ['PID', 'COMMAND'], processes: [['10', 'nginx: master']] })
    page('processes')
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }))
    const reads = vi.mocked(getBff).mock.calls.length
    window.dispatchEvent(new Event('visibilitychange'))
    expect(screen.getByText('nginx: master')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(vi.mocked(getBff).mock.calls.length).toBeGreaterThan(reads))
    expect(screen.getByRole('button', { name: 'Pause' })).toBeVisible()
  })

  it('asks for no processes of a stopped container', () => {
    page('processes')
    expect(screen.getByText('The container must be running to show its processes.')).toBeVisible()
    expect(getBff).not.toHaveBeenCalled()
  })

  it('keeps every link and action of a container on its own host', async () => {
    vi.mocked(startPlatformContainerAction).mockResolvedValue(actionOk({ id: 'container-id', started: true }))
    page('overview', 'host-2', 'Server 2')
    expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/host-2/container-id/logs'
    )
    expect(screen.getByRole('link', { name: 'runtime:latest' })).toHaveAttribute(
      'href',
      '/admin/docker/images/host-2/image-id'
    )
    expect(screen.getByRole('link', { name: '1 network' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/host-2/container-id/networks'
    )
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
