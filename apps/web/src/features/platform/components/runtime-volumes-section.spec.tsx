import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { refreshPlatformVolumeSizesAction } from '@/server/orchestrator/platform/volume-actions'
import { actionOk } from '@/shared/actions/action-result'
import { RuntimeVolumesSection } from './runtime-volumes-section'
import type { PlatformVolume, PlatformVolumesGridResult } from '@/shared/contracts/platform'

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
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

const grid = (
  items: PlatformVolume[],
  summary: Partial<PlatformVolumesGridResult['summary']> = {}
): PlatformVolumesGridResult => ({
  items,
  summary: {
    orphanedCount: items.filter(item => item.orphaned).length,
    orphanedBytes: 0,
    measuringCount: items.filter(item => item.size.state === 'measuring').length,
    ...summary
  },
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

const statusWith = (text: string) => {
  const status = screen.getAllByRole('status').find(element => element.textContent?.includes(text))
  if (!status) throw new Error(`No status says "${text}"`)
  return status
}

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
    expect(screen.getByText('Outdated ·')).toBeVisible()
  })

  it('shows how many sizes are left while they are measured, and holds the refresh until they are', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    render(
      <RuntimeVolumesSection
        volumesGrid={grid([pending], { measuringCount: 3 })}
        gridQuery={{ ownership: 'all' }}
      />
    )

    expect(statusWith('Measuring volume sizes')).toHaveTextContent('3 volumes left')
    expect(screen.getByRole('button', { name: 'Refresh sizes' })).toBeDisabled()
  })

  it('says when the helper could not read a volume and how to retry', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    render(
      <RuntimeVolumesSection
        volumesGrid={grid([volume({})])}
        gridQuery={{ ownership: 'all' }}
      />
    )

    expect(screen.getByText("Couldn't measure")).toBeVisible()
    expect(screen.getByRole('button', { name: 'Refresh sizes' })).toBeEnabled()
  })

  it('explains volumes of removed devices and lists only them on request', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    const removed = volume({
      name: 'rebroid-gone',
      applicationId: '3f1c9a52-7d0e-4c55-9a7e-0f6b2d1e8c44',
      applicationName: null,
      orphaned: true,
      size: { volumeName: 'rebroid-gone', bytes: 5 * 1024 ** 3, measuredAt: '2026-12-13T11:00:00Z', state: 'measured' }
    })
    render(
      <RuntimeVolumesSection
        volumesGrid={grid([removed, untracked], { orphanedBytes: 5 * 1024 ** 3 })}
        gridQuery={{ ownership: 'all' }}
      />
    )

    const notice = statusWith('1 volume belongs to a removed device')
    expect(notice).toHaveTextContent('(5.00 GB)')
    expect(screen.getByText('Removed device')).toBeVisible()
    expect(screen.queryByText('3f1c9a52-7d0e-4c55-9a7e-0f6b2d1e8c44')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show only these' }))
    expect(router.replace).toHaveBeenCalledWith('/runtime/volumes?ownership=all&deviceStatus=removed', {
      scroll: false
    })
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

  it('queues a size refresh, shows it started and reads the queued sizes at once', async () => {
    const fetch = vi.fn(() => new Promise(() => undefined))
    vi.stubGlobal('fetch', fetch)
    vi.mocked(refreshPlatformVolumeSizesAction).mockResolvedValue(actionOk({ queued: true }))
    render(
      <RuntimeVolumesSection
        volumesGrid={grid([untracked])}
        gridQuery={{ ownership: 'all' }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Refresh sizes' }))

    expect(refreshPlatformVolumeSizesAction).toHaveBeenCalledOnce()
    await waitFor(() => expect(statusWith('Measuring volume sizes')).toHaveTextContent('Starting the measurement'))
    expect(screen.getByRole('button', { name: 'Refresh sizes' })).toBeDisabled()
    expect(fetch).toHaveBeenCalledWith('/api/bff/platform/volumes?ownership=all', expect.anything())
  })
})
