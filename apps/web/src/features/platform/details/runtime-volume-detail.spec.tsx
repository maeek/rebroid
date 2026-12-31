import type { ReactNode } from 'react'
import { fireEvent, render as renderAlone, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  measurePlatformVolumeSizesAction,
  removePlatformVolumeAction
} from '@/server/orchestrator/platform/volume-actions'
import { actionOk } from '@/shared/actions/action-result'
import { WithQueries } from '@/test/with-queries'
import { RuntimeVolumePageContent } from './runtime-volume-detail'
import type { PlatformVolumeDetails, PlatformVolumeSize } from '@/shared/contracts/platform'

const render = (page: ReactNode) => renderAlone(page, { wrapper: WithQueries })

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => router }))
vi.mock('@/server/orchestrator/platform/volume-actions', () => ({
  measurePlatformVolumeSizesAction: vi.fn(),
  removePlatformVolumeAction: vi.fn()
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const details = (
  size: Partial<PlatformVolumeSize> = {},
  volume: Partial<PlatformVolumeDetails['volume']> = {}
): PlatformVolumeDetails & { hostId: string } => ({
  hostId: 'local',
  volume: {
    name: 'rebroid-app-1-data',
    driver: 'local',
    scope: 'local',
    createdAt: '2026-12-01T10:00:00Z',
    labels: { 'com.rebroid.managed': 'true' },
    managed: true,
    applicationId: 'app-1',
    applicationName: 'Pixel',
    profile: 'work',
    orphaned: false,
    ...volume,
    containers: [],
    size: {
      volumeName: 'rebroid-app-1-data',
      bytes: null,
      measuredAt: null,
      state: 'unknown',
      failure: null,
      ...size
    }
  },
  relatedContainers: [],
  inspect: {
    Name: 'rebroid-app-1-data',
    Mountpoint: '/var/lib/docker/volumes/rebroid-app-1-data/_data',
    Options: { o: 'bind', type: 'none', device: '/srv/pixel' }
  }
})

describe('RuntimeVolumePageContent', () => {
  afterEach(() => {
    vi.mocked(measurePlatformVolumeSizesAction).mockReset()
    vi.mocked(removePlatformVolumeAction).mockReset()
    vi.mocked(toast).mockReset()
    router.push.mockReset()
  })

  it('closes the dialog after removing the volume and stays disabled while the page navigates away', async () => {
    vi.mocked(removePlatformVolumeAction).mockResolvedValue(actionOk({ id: 'rebroid-app-1-data', removed: true }))
    render(<RuntimeVolumePageContent details={details({}, { orphaned: true })} />)

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove volume' }))

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/admin/docker/volumes'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()
    expect(removePlatformVolumeAction).toHaveBeenCalledExactlyOnceWith({ hostId: 'local', id: 'rebroid-app-1-data' })
  })
})
