import { IconPlugConnectedX } from '@tabler/icons-react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RelatedContainersGrid } from './related-containers-grid'
import type { PlatformContainer } from '@/shared/contracts/platform'

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/docker/images',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  killPlatformContainerAction: vi.fn(),
  pausePlatformContainerAction: vi.fn(),
  renamePlatformContainerAction: vi.fn(),
  unpausePlatformContainerAction: vi.fn(),
  restartPlatformContainersAction: vi.fn(),
  removePlatformContainerAction: vi.fn(),
  removePlatformContainersAction: vi.fn(),
  restartPlatformContainerAction: vi.fn(),
  startPlatformContainerAction: vi.fn(),
  startPlatformContainersAction: vi.fn(),
  stopPlatformContainerAction: vi.fn(),
  stopPlatformContainersAction: vi.fn()
}))

const container: PlatformContainer = {
  id: 'container-id',
  shortId: 'container',
  names: ['Worker'],
  image: 'runtime:latest',
  imageId: 'sha256:image',
  state: 'running',
  status: 'Up',
  managed: true,
  orphaned: false,
  applicationId: 'app-id',
  applicationName: 'Inventory worker',
  component: 'runtime',
  networks: [],
  ports: [],
  labels: {},
  command: 'boot',
  createdAt: '2026-01-01'
}

describe('related container references', () => {
  it('links the container and its image to their resource pages', () => {
    render(
      <RelatedContainersGrid
        hostId='local'
        containers={[container]}
        relation='image'
      />
    )
    expect(screen.getByRole('link', { name: 'Worker' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/container-id'
    )
    expect(screen.getByRole('link', { name: 'runtime:latest' })).toHaveAttribute(
      'href',
      '/admin/docker/images/local/sha256%3Aimage'
    )
  })

  it('links known applications and leaves unmanaged references as plain text', () => {
    render(
      <RelatedContainersGrid
        hostId='local'
        containers={[container, { ...container, id: 'other', names: ['Unmanaged worker'], applicationId: null }]}
        relation='application'
      />
    )
    expect(screen.getByRole('link', { name: 'Inventory worker' })).toHaveAttribute('href', '/machines/android/app-id')
    expect(screen.getByText('Unmanaged', { exact: true })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Unmanaged' })).toBeNull()
  })

  it('stays on the host of the containers', () => {
    render(
      <RelatedContainersGrid
        hostId='host-2'
        containers={[container]}
        relation='image'
      />
    )
    expect(screen.getByRole('link', { name: 'Worker' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/host-2/container-id'
    )
    expect(screen.getByRole('link', { name: 'runtime:latest' })).toHaveAttribute(
      'href',
      '/admin/docker/images/host-2/sha256%3Aimage'
    )
  })

  it('names no device for the containers of another host', () => {
    render(
      <RelatedContainersGrid
        hostId='host-2'
        containers={[container]}
        relation='application'
      />
    )
    expect(screen.getByRole('link', { name: 'Worker' })).toBeVisible()
    expect(screen.queryByText('Inventory worker')).toBeNull()
  })

  it('offers no change and no terminal on one of Rebroid’s own services', async () => {
    const service = { ...container, managed: false, applicationId: null, component: null, ownService: true }
    render(
      <RelatedContainersGrid
        hostId='local'
        containers={[service]}
        relation='image'
      />
    )
    fireEvent.contextMenu(screen.getAllByRole('row')[1])
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: 'Logs' })).toBeVisible()
    for (const name of ['Terminal', 'Restart', 'Stop', 'Pause', 'Force off', 'Rename', 'Remove'])
      expect(within(menu).queryByRole('menuitem', { name: new RegExp(name) })).toBeNull()
  })

  it('offers every action of the container and what the list adds, with Remove last', async () => {
    render(
      <RelatedContainersGrid
        hostId='local'
        containers={[container]}
        relation='image'
        rowActions={() => [{ id: 'detach', label: 'Detach', icon: IconPlugConnectedX, onSelect: vi.fn() }]}
      />
    )
    fireEvent.contextMenu(screen.getAllByRole('row')[1])
    const items = within(await screen.findByRole('menu')).getAllByRole('menuitem')
    const names = items.map(item => item.textContent)
    expect(names).toEqual(expect.arrayContaining(['Details', 'Logs', 'Terminal', 'Stop', 'Detach']))
    expect(names).not.toContain('Start')
    expect(names.at(-1)).toBe('Remove')
    expect(items.at(-1)).toHaveAttribute('data-variant', 'danger')
    fireEvent.click(items.at(-1)!)
    expect(await screen.findByRole('dialog', { name: /Worker/ })).toBeVisible()
  })
})
