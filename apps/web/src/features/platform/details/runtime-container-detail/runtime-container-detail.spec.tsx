import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { containerResourceHref, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { stubViewport } from '@/shared/testing/viewport'
import { RuntimeContainerDetail } from './runtime-container-detail'
import type { PlatformContainerDetails } from '@/shared/contracts/platform'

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

  it('offers Restart only for a running device runtime', () => {
    details.container.state = 'running'
    page()
    expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled()
  })

  it('has the way back and its power actions in the bar of a phone', () => {
    stubViewport('phone')
    details.container.state = 'running'
    page()
    const bar = within(screen.getByRole('toolbar', { name: 'Page actions' }))
    expect(bar.getByRole('link', { name: 'Back to Containers' })).toHaveAttribute('href', '/admin/docker/containers')
    expect(bar.getByRole('button', { name: 'Stop' })).toBeEnabled()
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
})
