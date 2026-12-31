import { render, screen } from '@testing-library/react'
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
})
