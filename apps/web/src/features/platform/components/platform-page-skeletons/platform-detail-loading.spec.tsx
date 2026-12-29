import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { beforeEach, expect, it, vi } from 'vitest'
import { RuntimeContainerDetailPageLoading } from './platform-container-detail-page-skeleton'
import {
  RuntimeNetworkDetailPageLoading,
  RuntimeVolumeDetailPageLoading
} from './platform-resource-detail-page-skeleton'

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useSelectedLayoutSegments: () => []
}))

const client = new QueryClient()
const show = (path: string, page: ReactNode) => {
  vi.mocked(usePathname).mockReturnValue(path)
  render(<QueryClientProvider client={client}>{page}</QueryClientProvider>)
}
/** What the list of one kind showed last. */
const seen = (resource: string, items: object[]) =>
  client.setQueryData(['seen', `docker-${resource}`, '{}'], {
    grid: {
      items,
      hosts: [
        { id: 'local', name: 'This host' },
        { id: 'vps', name: 'VPS' }
      ],
      unavailableHosts: []
    }
  })

beforeEach(() => client.clear())

it('names a container that a list showed and links its sections before the page has answered', () => {
  seen('containers', [
    { hostId: 'local', id: 'abc', shortId: 'abc', names: ['other-host'], state: 'exited', labels: {} },
    { hostId: 'vps', id: 'abc', shortId: 'abc', names: ['jellyfin'], state: 'running', labels: {} }
  ])
  show('/admin/docker/containers/vps/abc', <RuntimeContainerDetailPageLoading />)
  expect(screen.getByRole('heading', { level: 1, name: 'jellyfin' })).toBeVisible()
  expect(screen.getAllByText('VPS')[0]).toBeVisible()
  expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute('href', '/admin/docker/containers/vps/abc/logs')
  // Nothing can be changed by what a list showed some minutes ago.
  expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled()
})

it('links the sections of a network that no list has shown', () => {
  show('/admin/docker/networks/local/net-1/configuration', <RuntimeNetworkDetailPageLoading />)
  expect(screen.getByRole('link', { name: 'Inspect' })).toHaveAttribute(
    'href',
    '/admin/docker/networks/local/net-1/inspect'
  )
})

it('takes the name of a volume from its address', () => {
  show('/admin/docker/volumes/local/media%40home', <RuntimeVolumeDetailPageLoading />)
  expect(screen.getByRole('heading', { level: 1, name: 'media@home' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Inspect' })).toHaveAttribute(
    'href',
    '/admin/docker/volumes/local/media%40home/inspect'
  )
})
