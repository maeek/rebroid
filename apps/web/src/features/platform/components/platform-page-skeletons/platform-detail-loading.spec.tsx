import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { beforeEach, expect, it, vi } from 'vitest'
import { RuntimeNetworkDetailPageLoading } from './platform-resource-detail-page-skeleton'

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

beforeEach(() => client.clear())

it('links the sections of a network that no list has shown', () => {
  show('/admin/docker/networks/local/net-1/configuration', <RuntimeNetworkDetailPageLoading />)
  expect(screen.getByRole('link', { name: 'Inspect' })).toHaveAttribute(
    'href',
    '/admin/docker/networks/local/net-1/inspect'
  )
})
