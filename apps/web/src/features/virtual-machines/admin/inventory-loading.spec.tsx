import { type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { previewNetworkReads, previewVolumes } from './inventory-preview'
import { networksPage, networkPage } from './network-model'
import { NetworkPageLoading } from './network-page-loading'
import { VolumesPageFrame } from './volumes-page-frame'

const address = vi.hoisted(() => ({ path: '/', params: {} as Record<string, string>, refresh: vi.fn() }))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  useParams: () => address.params,
  usePathname: () => address.path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: address.refresh }),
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
const pool = previewVolumes.pool!

let client: QueryClient
beforeEach(() => {
  client = new QueryClient()
  address.params = {}
  address.refresh.mockReset()
})
const show = (page: ReactNode) => render(<QueryClientProvider client={client}>{page}</QueryClientProvider>)
const at = (page: string, params: Record<string, string>) => {
  address.path = page
  address.params = params
}

describe('the page of a network', () => {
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
})
