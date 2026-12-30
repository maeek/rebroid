import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { previewNetworkPage, previewNetworkReads, previewPoolReads, previewVolumes } from './inventory-preview'
import { networksPage, networkPage, networkViews } from './network-model'
import { NetworkPageFrame } from './network-page-frame'
import { NetworkPageLoading } from './network-page-loading'
import { NetworksPageClient } from './networks-page-client'
import { NetworksPageLoading } from './networks-page-loading'
import { StoragePoolsPageLoading } from './storage-pools-page-loading'
import { VolumesPageFrame, VolumesPageLoading } from './volumes-page-frame'

const address = vi.hoisted(() => ({ path: '/', params: {} as Record<string, string> }))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  useParams: () => address.params,
  usePathname: () => address.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/network-actions', () => ({
  removeVirtualMachineNetworksAction: vi.fn(),
  restartVirtualMachineNetworksAction: vi.fn(),
  setVirtualMachineNetworkAutostartAction: vi.fn(),
  startVirtualMachineNetworksAction: vi.fn(),
  stopVirtualMachineNetworksAction: vi.fn(),
  updateVirtualMachineNetworkConfigAction: vi.fn()
}))

const never = <T,>() => new Promise<T>(() => undefined)
const network = previewNetworkPage.network!
const pool = previewVolumes.pool!

let client: QueryClient
beforeEach(() => {
  client = new QueryClient()
  address.params = {}
})
const show = (page: ReactNode) => render(<QueryClientProvider client={client}>{page}</QueryClientProvider>)
const at = (page: string, params: Record<string, string>) => {
  address.path = page
  address.params = params
}
const link = (name: string) => screen.getByRole('link', { name })

describe('the lists of networks and of storage before the hosts have answered', () => {
  it.each([
    ['networks', NetworksPageLoading],
    ['storage', StoragePoolsPageLoading]
  ])('have their columns and the place of Add: %s', (_, Page) => {
    show(<Page />)
    expect(screen.getByRole('columnheader', { name: /^State/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Add/ })).toBeDisabled()
  })

  it('show again what they showed last, which can be opened and not changed', async () => {
    const { unmount } = show(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />)
    await waitFor(() => expect(client.getQueryCache().findAll({ queryKey: ['seen', networksPage] })).toHaveLength(1))
    unmount()
    show(<NetworksPageClient source={{ pending: never() }} />)
    expect(link('isolated-lab')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Add/ })).toBeDisabled()
  })
})

describe('the page of a network', () => {
  const pending = {
    xml: { pending: never() },
    machines: { pending: never() },
    config: { pending: never() },
    leases: { pending: never() }
  } as const

  it.each(networkViews)('has its heading and sections while the parts are read: %s', view => {
    at(view === 'overview' ? networkPage : `${networkPage}/${view}`, {})
    show(
      <NetworkPageFrame
        host={previewNetworkPage.host}
        network={network}
        parts={pending as never}
      />
    )
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('default')
    expect(within(screen.getByRole('navigation', { name: 'Network sections' })).getAllByRole('link')).toHaveLength(5)
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled()
    expect(screen.queryByText(/could not be read/i)).toBeNull()
  })

  it('shows the network of the list that led here, which waits to be changed', () => {
    client.setQueryData(['seen', networksPage, ''], previewNetworkReads)
    const listed = previewNetworkReads[0].list!.networks[0]
    at(networkPage, { hostId: listed.hostId, networkUuid: listed.uuid })
    show(<NetworkPageLoading />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('default')
    expect(screen.getByText('192.168.122.2 – 192.168.122.254')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled()
  })
})

describe('the page of a storage pool', () => {
  const host = previewVolumes.volumes.host

  it('shows the pool while its volumes are read', () => {
    at('/admin/virtual-machines/storage-pools/x/y', {})
    show(
      <VolumesPageFrame
        host={host}
        pool={pool}
        poolUuid={pool.uuid}
        parts={{ volumes: { pending: never() }, users: { pending: never() } }}
      />
    )
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(pool.name)
    expect(screen.getByRole('meter')).toBeInTheDocument()
    expect(screen.queryByText('Not available')).toBeNull()
  })

  it('keeps the pool when its volumes cannot be read', () => {
    at('/admin/virtual-machines/storage-pools/x/y/volumes', {})
    show(
      <VolumesPageFrame
        host={host}
        pool={pool}
        poolUuid={pool.uuid}
        parts={{
          volumes: { value: { ok: false, failure: { kind: 'unavailable', requestId: 'req-7' } } },
          users: { value: {} }
        }}
      />
    )
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(pool.name)
    expect(screen.getByText('Could not load the volumes')).toBeInTheDocument()
    expect(screen.queryByText('No volumes')).toBeNull()
  })

  it('lets nobody delete a volume before it is known which machines use it', () => {
    at('/admin/virtual-machines/storage-pools/x/y/volumes', {})
    show(
      <VolumesPageFrame
        host={host}
        pool={pool}
        poolUuid={pool.uuid}
        parts={{
          volumes: { value: { ok: true, data: previewVolumes.volumes.volumes ?? null } },
          users: { pending: never() }
        }}
      />
    )
    expect(screen.getByText('build-ubuntu.qcow2')).toBeInTheDocument()
    for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).toHaveAttribute('aria-disabled', 'true')
  })

  it('shows the pool of the list that led here, which waits to be changed', () => {
    client.setQueryData(['seen', '/admin/virtual-machines/storage-pools', ''], previewPoolReads)
    at('/admin/virtual-machines/storage-pools/x/y', { hostId: pool.hostId, poolUuid: pool.uuid })
    show(<VolumesPageLoading />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(pool.name)
    expect(screen.getByRole('switch', { name: 'Autostart' })).toHaveAttribute('aria-disabled', 'true')
  })
})
