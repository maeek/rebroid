import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { refreshPlatformVolumeSizesAction } from '@/server/orchestrator/platform/volume-actions'
import { actionOk } from '@/shared/actions/action-result'
import { RuntimeVolumesSection } from './runtime-volumes-section'
import type { PlatformVolume, PlatformVolumesGridResult } from '@/shared/contracts/platform'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() })
}))
vi.mock('@/server/orchestrator/platform/volume-actions', () => ({ refreshPlatformVolumeSizesAction: vi.fn() }))

const volume = (overrides: Partial<PlatformVolume>): PlatformVolume => ({
  name: 'rebroid-data-1',
  driver: 'local',
  scope: 'local',
  createdAt: '2026-12-01T10:00:00Z',
  labels: {},
  managed: true,
  applicationId: 'app-1',
  applicationName: 'Pixel',
  profile: null,
  orphaned: false,
  containers: [],
  size: { volumeName: 'rebroid-data-1', bytes: null, measuredAt: null, state: 'unknown' },
  ...overrides
})

const grid = (items: PlatformVolume[]): PlatformVolumesGridResult => ({
  items,
  facets: { drivers: ['local'], applications: ['app-1'], applicationNames: { 'app-1': 'Pixel' } }
})

const pending = volume({
  profile: 'work',
  containers: [{ id: 'container-1', name: 'pixel-runtime' }],
  size: { volumeName: 'rebroid-data-1', bytes: null, measuredAt: null, state: 'measuring' }
})
const untracked = volume({
  name: 'scratch',
  managed: false,
  applicationId: null,
  applicationName: null,
  size: { volumeName: 'scratch', bytes: 3 * 1024 ** 2, measuredAt: '2026-12-13T11:00:00Z', state: 'stale' }
})

describe('RuntimeVolumesSection', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('shows each volume with its device, mounting containers and size estimate', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    render(
      <RuntimeVolumesSection
        volumesGrid={grid([pending, untracked])}
        gridQuery={{ ownership: 'all' }}
      />
    )

    expect(screen.getByRole('link', { name: 'Pixel' })).toHaveAttribute('href', '/devices/app-1')
    expect(screen.getByText('Profile work')).toBeVisible()
    expect(screen.getByRole('link', { name: 'pixel-runtime' })).toHaveAttribute(
      'href',
      '/runtime/containers/container-1'
    )
    expect(screen.getByText('Measuring…')).toBeVisible()
    expect(screen.getByText('Untracked')).toBeVisible()
    expect(screen.getByText('3.00 MB')).toBeVisible()
    expect(screen.getByText('Stale ·')).toBeVisible()
  })

  it('explains sizes that need the helper image instead of looking stuck', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    render(
      <RuntimeVolumesSection
        volumesGrid={grid([
          volume({ size: { volumeName: 'rebroid-data-1', bytes: null, measuredAt: null, state: 'unavailable' } })
        ])}
        gridQuery={{ ownership: 'all' }}
      />
    )

    expect(screen.getByText('Unavailable')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Volume sizes are unavailable')
    expect(screen.getByRole('status')).toHaveTextContent('BACKUP_HELPER_IMAGE')
  })

  it('polls the volume route until a pending size is measured', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    const measured = volume({
      size: { volumeName: 'rebroid-data-1', bytes: 1024, measuredAt: '2026-12-13T12:00:00Z', state: 'measured' }
    })
    const fetch = vi.fn(() => Promise.resolve(Response.json(actionOk(grid([measured])))))
    vi.stubGlobal('fetch', fetch)
    render(
      <RuntimeVolumesSection
        volumesGrid={grid([pending])}
        gridQuery={{ ownership: 'managed', q: 'data' }}
      />
    )

    await act(() => vi.advanceTimersByTimeAsync(5_000))

    expect(fetch).toHaveBeenCalledWith('/api/bff/platform/volumes?q=data', expect.anything())
    expect(screen.getByText('1.00 KB')).toBeVisible()
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('queues a size refresh without waiting for the measurement', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    vi.mocked(refreshPlatformVolumeSizesAction).mockResolvedValue(actionOk({ queued: true }))
    render(
      <RuntimeVolumesSection
        volumesGrid={grid([untracked])}
        gridQuery={{ ownership: 'all' }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Refresh sizes' }))

    expect(refreshPlatformVolumeSizesAction).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh sizes' })).toBeEnabled())
  })
})
