import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  cancelPlatformVolumeSizeMeasurementAction,
  measurePlatformVolumeSizesAction,
  removePlatformVolumesAction
} from '@/server/orchestrator/platform/volume-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { openAddress } from '@/shared/testing/address-search-params'
import { RuntimeVolumesSection } from './runtime-volumes-section'
import type { DockerInventory, PlatformVolume } from '@/shared/contracts/platform'

vi.mock('next/navigation', async () => ({
  unstable_rethrow: vi.fn(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/platform/volume-actions', () => ({
  cancelPlatformVolumeSizeMeasurementAction: vi.fn(),
  measurePlatformVolumeSizesAction: vi.fn(),
  removePlatformVolumesAction: vi.fn()
}))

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
  size: { volumeName: 'rebroid-data-1', bytes: null, measuredAt: null, state: 'unknown', failure: null },
  ...overrides
})

const listOf = (volumes: PlatformVolume[]): DockerInventory<PlatformVolume> => ({
  rows: volumes.map(item => ({ ...item, hostId: 'local', hostName: 'This host' })),
  hosts: [{ id: 'local', name: 'This host' }],
  unavailableHosts: []
})
/** Volumes that wait for their size next to `pending`. */
const waiting = (...names: string[]) => names.map(name => volume({ ...pending, name }))

const pending = volume({
  profile: 'work',
  containers: [{ id: 'container-1', name: 'pixel-runtime' }],
  size: { volumeName: 'rebroid-data-1', bytes: null, measuredAt: null, state: 'measuring', failure: null }
})
const untracked = volume({
  name: 'scratch',
  managed: false,
  applicationId: null,
  applicationName: null,
  size: {
    volumeName: 'scratch',
    bytes: 3 * 1024 ** 2,
    measuredAt: '2026-12-13T11:00:00Z',
    state: 'measured',
    failure: null
  }
})

const statusWith = (text: string) => {
  const status = screen.getAllByRole('status').find(element => element.textContent?.includes(text))
  if (!status) throw new Error(`No status says "${text}"`)
  return status
}

describe('RuntimeVolumesSection', () => {
  beforeEach(() => openAddress('/admin/docker/volumes'))
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.mocked(measurePlatformVolumeSizesAction).mockReset()
    vi.mocked(cancelPlatformVolumeSizeMeasurementAction).mockReset()
    vi.mocked(removePlatformVolumesAction).mockReset()
  })

  it('shows each volume with its device, mounting containers and size estimate', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    render(<RuntimeVolumesSection inventory={listOf([pending, untracked])} />)

    expect(screen.getByRole('link', { name: 'Pixel' })).toHaveAttribute('href', '/machines/android/app-1')
    expect(screen.getByText('Profile work')).toBeVisible()
    expect(screen.getByRole('link', { name: 'pixel-runtime' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/container-1'
    )
    expect(screen.getByText('Measuring…')).toBeVisible()
    expect(screen.queryByText('Untracked')).toBeNull()
    expect(screen.getByText('3.00 MB')).toBeVisible()
    expect(screen.getByText('Measured')).toBeVisible()
    expect(screen.getByRole('link', { name: 'scratch' })).toHaveAttribute('href', '/admin/docker/volumes/local/scratch')
  })

  it('shows how many sizes are left while they are measured, and holds new measurements until they are', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    render(<RuntimeVolumesSection inventory={listOf([pending, ...waiting('b', 'c')])} />)

    expect(statusWith('Measuring volume sizes')).toHaveTextContent('3 volumes left')
    expect(screen.getByRole('button', { name: 'Measure sizes' })).toBeDisabled()
  })

  it('stops the running measurement from its notice and reads the sizes again at once', async () => {
    const fetch = vi.fn(() => new Promise(() => undefined))
    vi.stubGlobal('fetch', fetch)
    vi.mocked(cancelPlatformVolumeSizeMeasurementAction).mockResolvedValue(
      actionOk({ cancelled: true, volumeCount: 3 })
    )
    render(<RuntimeVolumesSection inventory={listOf([pending, ...waiting('b', 'c')])} />)
    fetch.mockClear()

    fireEvent.click(within(statusWith('Measuring volume sizes')).getByRole('button', { name: 'Stop' }))

    await waitFor(() => expect(cancelPlatformVolumeSizeMeasurementAction).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/bff/platform/volumes', expect.anything()))
  })

  it('marks a volume that has not been measured in its row, without measuring it', () => {
    const fetch = vi.fn(() => new Promise(() => undefined))
    vi.stubGlobal('fetch', fetch)
    render(<RuntimeVolumesSection inventory={listOf([volume({})])} />)

    expect(screen.getByText('Not measured')).toBeVisible()
    expect(measurePlatformVolumeSizesAction).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('marks only the volume that could not be measured', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    const broken = volume({
      name: 'immich_app-data',
      managed: false,
      applicationId: null,
      size: {
        volumeName: 'immich_app-data',
        bytes: null,
        measuredAt: null,
        state: 'failed',
        failure: { reason: 'Docker could not mount this volume: no such file', failedAt: '2026-12-13T12:00:00Z' }
      }
    })
    render(<RuntimeVolumesSection inventory={listOf([broken, untracked])} />)

    expect(screen.getByText("Couldn't measure")).toBeVisible()
    expect(screen.getByText('3.00 MB')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Measure sizes' })).toBeEnabled()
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
      size: {
        volumeName: 'rebroid-gone',
        bytes: 5 * 1024 ** 3,
        measuredAt: '2026-12-13T11:00:00Z',
        state: 'measured',
        failure: null
      }
    })
    render(<RuntimeVolumesSection inventory={listOf([removed, untracked])} />)

    const notice = statusWith('1 volume belongs to a removed machine')
    expect(notice).toHaveTextContent('(5.00 GB)')
    expect(screen.getByText('Removed machine')).toBeVisible()
    expect(screen.queryByText('3f1c9a52-7d0e-4c55-9a7e-0f6b2d1e8c44')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show only these' }))
    expect(window.location.search).toBe('?deviceStatus=removed')
    expect(screen.getByRole('link', { name: 'rebroid-gone' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'scratch' })).toBeNull()
  })

  it('explains sizes that need the helper image instead of looking stuck', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    render(
      <RuntimeVolumesSection
        inventory={listOf([
          volume({
            size: { volumeName: 'rebroid-data-1', bytes: null, measuredAt: null, state: 'unavailable', failure: null }
          })
        ])}
      />
    )

    expect(screen.getByText('Unavailable')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Volume sizes are unavailable')
    expect(screen.getByRole('status')).toHaveTextContent('BACKUP_HELPER_IMAGE')
  })

  it('polls the volume route until a pending size is measured', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    const measured = volume({
      size: {
        volumeName: 'rebroid-data-1',
        bytes: 1024,
        measuredAt: '2026-12-13T12:00:00Z',
        state: 'measured',
        failure: null
      }
    })
    const fetch = vi.fn(() => Promise.resolve(Response.json(actionOk(listOf([measured, untracked])))))
    vi.stubGlobal('fetch', fetch)
    openAddress('/admin/docker/volumes?q=data-1&sort=name%3Adesc')
    render(<RuntimeVolumesSection inventory={listOf([pending, untracked])} />)

    await act(() => vi.advanceTimersByTimeAsync(5_000))

    expect(fetch).toHaveBeenCalledWith('/api/bff/platform/volumes', expect.anything())
    expect(screen.getByText('1.00 KB')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'scratch' })).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('measures only the volumes shown on request, shows it started and reads the queued sizes at once', async () => {
    const fetch = vi.fn(() => new Promise(() => undefined))
    vi.stubGlobal('fetch', fetch)
    vi.mocked(measurePlatformVolumeSizesAction).mockResolvedValue(actionOk({ queued: true, volumeCount: 1 }))
    render(<RuntimeVolumesSection inventory={listOf([untracked])} />)

    fireEvent.click(screen.getByRole('button', { name: 'Measure sizes' }))

    expect(measurePlatformVolumeSizesAction).toHaveBeenCalledWith(['scratch'])
    await waitFor(() => expect(statusWith('Measuring volume sizes')).toHaveTextContent('Starting the measurement'))
    expect(screen.getByRole('button', { name: 'Measure sizes' })).toBeDisabled()
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/bff/platform/volumes', expect.anything()))
  })

  it('keeps progress for an accepted batch when a later batch fails, and says the rest were not queued', async () => {
    const fetch = vi.fn(() => new Promise(() => undefined))
    vi.stubGlobal('fetch', fetch)
    vi.mocked(measurePlatformVolumeSizesAction)
      .mockResolvedValueOnce(actionOk({ queued: true, volumeCount: 1000 }))
      .mockResolvedValueOnce(
        actionError({ code: 'upstream_unavailable', message: 'The orchestrator is not reachable.' })
      )
    const volumes = Array.from({ length: 1001 }, (_, index) =>
      volume({
        name: `volume-${index}`,
        size: {
          volumeName: `volume-${index}`,
          bytes: 1024,
          measuredAt: '2026-12-13T11:00:00Z',
          state: 'measured',
          failure: null
        }
      })
    )
    render(<RuntimeVolumesSection inventory={listOf(volumes)} />)

    fireEvent.click(screen.getByRole('button', { name: 'Measure sizes' }))

    await waitFor(() => expect(measurePlatformVolumeSizesAction).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Measuring 1,000 volumes, but could not queue the rest',
          description: 'A service Rebroid needs is unavailable.',
          detail: 'The orchestrator is not reachable.',
          variant: 'danger'
        })
      )
    )
    expect(statusWith('Measuring volume sizes')).toHaveTextContent('Starting the measurement')
    expect(within(statusWith('Measuring volume sizes')).getByRole('button', { name: 'Stop' })).toBeVisible()
    expect(fetch).toHaveBeenCalledWith('/api/bff/platform/volumes', expect.anything())
  })

  it('measures only the selected volumes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    vi.mocked(measurePlatformVolumeSizesAction).mockResolvedValue(actionOk({ queued: true, volumeCount: 1 }))
    render(<RuntimeVolumesSection inventory={listOf([untracked, volume({})])} />)

    fireEvent.click(within(screen.getByRole('row', { name: /scratch/ })).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Measure selected' }))

    await waitFor(() => expect(measurePlatformVolumeSizesAction).toHaveBeenCalledWith(['scratch']))
  })

  it('removes only the selected volumes nothing uses, after confirmation, and says which stay', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    vi.mocked(removePlatformVolumesAction).mockResolvedValue(actionOk([actionOk({ id: 'x', removed: true })]))
    const orphan = volume({ name: 'rebroid-data-gone', applicationId: 'app-gone', orphaned: true })
    const mounted = volume({
      name: 'mounted',
      managed: false,
      applicationId: null,
      containers: [{ id: 'c1', name: 'immich' }]
    })
    render(<RuntimeVolumesSection inventory={listOf([orphan, mounted, volume({})])} />)

    for (const name of [/rebroid-data-gone/, /mounted/, /rebroid-data-1/]) {
      fireEvent.click(within(screen.getByRole('row', { name })).getByRole('checkbox'))
    }
    fireEvent.click(screen.getByRole('button', { name: 'Remove selected' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Remove “rebroid-data-gone”?')
    expect(dialog).toHaveTextContent('2 selected volumes are in use or hold data of existing machines, and stay.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove volume' }))

    await waitFor(() =>
      expect(removePlatformVolumesAction).toHaveBeenCalledExactlyOnceWith([
        { hostId: 'local', id: 'rebroid-data-gone' }
      ])
    )
  })

  it('keeps two volumes of one name on different hosts apart, and measures only the local one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    vi.mocked(removePlatformVolumesAction).mockResolvedValue(actionOk([actionOk({ id: 'scratch', removed: true })]))
    vi.mocked(measurePlatformVolumeSizesAction).mockResolvedValue(actionOk({ queued: true, volumeCount: 1 }))
    const hostId = '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'
    const twoHosts = listOf([untracked, untracked])
    twoHosts.hosts.push({ id: hostId, name: 'Lab' })
    Object.assign(twoHosts.rows[1], { hostId, hostName: 'Lab' })
    render(<RuntimeVolumesSection inventory={twoHosts} />)

    expect(screen.getAllByRole('link', { name: 'scratch' }).map(link => link.getAttribute('href'))).toEqual([
      `/admin/docker/volumes/${hostId}/scratch`,
      '/admin/docker/volumes/local/scratch'
    ])
    const [remoteRow] = screen.getAllByRole('row', { name: /scratch/ })
    expect(within(remoteRow).queryByText('3.00 MB')).toBeNull()
    fireEvent.click(within(remoteRow).getByRole('checkbox'))
    expect(screen.getByRole('button', { name: 'Measure selected' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Remove selected' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove “scratch · Lab”?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove volume' }))
    await waitFor(() =>
      expect(removePlatformVolumesAction).toHaveBeenCalledExactlyOnceWith([{ hostId, id: 'scratch' }])
    )

    // The page is reachable again once the dialog has closed.
    fireEvent.click(await screen.findByRole('button', { name: 'Measure sizes' }))
    await waitFor(() => expect(measurePlatformVolumeSizesAction).toHaveBeenCalledExactlyOnceWith(['scratch']))
  })

  it('cannot remove when every selected volume is in use or holds device data', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined))
    )
    render(<RuntimeVolumesSection inventory={listOf([volume({})])} />)

    fireEvent.click(within(screen.getByRole('row', { name: /rebroid-data-1/ })).getByRole('checkbox'))

    expect(screen.getByRole('button', { name: 'Remove selected' })).toBeDisabled()
  })
})
