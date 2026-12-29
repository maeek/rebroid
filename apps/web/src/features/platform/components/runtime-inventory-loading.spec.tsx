import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { WithQueries } from '@/test/with-queries'
import { RuntimeInventoryEmptyState } from './platform-resource-scope-filter'
import { RuntimeContainersPageLoading } from './runtime-containers-page-client'
import { RuntimeImagesPageLoading } from './runtime-images-page-client'
import { RuntimeNetworksPageLoading } from './runtime-networks-page-client'
import { RuntimeVolumesPageLoading } from './runtime-volumes-page-client'

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))

const oneHost = { hosts: [{ id: 'local', name: 'This host' }], unavailableHosts: [] }

const expectLoadingGrid = (headings: string[]) => {
  expect(screen.getAllByTestId('data-grid-skeleton-row')).toHaveLength(6)
  for (const heading of headings) {
    expect(screen.getByRole('columnheader', { name: heading })).toBeTruthy()
  }
}

describe('runtime inventory loading geometry', () => {
  it('explains an empty managed inventory and offers the complete host scope', () => {
    const onShowAll = vi.fn()
    const { rerender } = render(
      <RuntimeInventoryEmptyState
        resource='containers'
        ownership='managed'
        grid={oneHost}
        onShowAll={onShowAll}
        onShowAllHosts={vi.fn()}
      />
    )
    expect(screen.getByRole('heading', { name: 'No Rebroid-managed containers' })).toBeVisible()
    expect(screen.getByText('Other Docker containers may be available on this host.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Show all Docker resources' }))
    expect(onShowAll).toHaveBeenCalledOnce()
    rerender(
      <RuntimeInventoryEmptyState
        resource='containers'
        ownership='all'
        grid={oneHost}
        onShowAll={onShowAll}
        onShowAllHosts={vi.fn()}
      />
    )
    expect(screen.getByRole('heading', { name: 'No Docker containers' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Show all Docker resources' })).toBeNull()
  })

  it('uses the real image columns without a duplicate actions column', () => {
    render(
      <FeatureFlagsProvider manifest={null}>
        <RuntimeImagesPageLoading />
      </FeatureFlagsProvider>,
      { wrapper: WithQueries }
    )

    expectLoadingGrid(['Image', 'Status', 'Size', 'Created', 'Used by'])
    expect(screen.getByRole('navigation', { name: 'breadcrumb' })).toHaveTextContent('DockerImages')
    expect(screen.getAllByRole('columnheader')).toHaveLength(8)
  })

  it('uses the real container columns without a duplicate actions column', () => {
    render(<RuntimeContainersPageLoading />, { wrapper: WithQueries })

    expectLoadingGrid([
      'Container',
      'State',
      'Updates',
      'Image',
      'CPU',
      'Memory',
      'Project',
      'Ports',
      'Machine',
      'Networks'
    ])
    expect(screen.getByRole('navigation', { name: 'breadcrumb' })).toHaveTextContent('DockerContainers')
    expect(screen.getAllByRole('columnheader')).toHaveLength(13)
  })

  it('uses the real network columns', () => {
    render(<RuntimeNetworksPageLoading />, { wrapper: WithQueries })

    expectLoadingGrid(['Network', 'Driver', 'Scope', 'Subnet', 'Gateway', 'Containers'])
    expect(screen.getByRole('navigation', { name: 'breadcrumb' })).toHaveTextContent('DockerNetworks')
    expect(screen.getAllByRole('columnheader')).toHaveLength(9)
  })

  it('uses the real volume columns', () => {
    render(<RuntimeVolumesPageLoading />, { wrapper: WithQueries })

    expectLoadingGrid(['Volume', 'Machine', 'Size', 'Mounted by', 'Created'])
    expect(screen.getAllByRole('columnheader')).toHaveLength(8)
    expect(screen.getByRole('navigation', { name: 'breadcrumb' })).toHaveTextContent('DockerVolumes')
  })
})
