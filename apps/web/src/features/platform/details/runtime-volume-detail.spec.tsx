import type { ReactNode } from 'react'
import { fireEvent, render as renderAlone, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  measurePlatformVolumeSizesAction,
  removePlatformVolumeAction
} from '@/server/orchestrator/platform/volume-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { WithQueries } from '@/test/with-queries'
import { readVolumeInspect, RuntimeVolumePageContent } from './runtime-volume-detail'
import type { PlatformContainer, PlatformVolumeDetails, PlatformVolumeSize } from '@/shared/contracts/platform'

const render = (page: ReactNode) => renderAlone(page, { wrapper: WithQueries })

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => router }))
vi.mock('@/server/orchestrator/platform/volume-actions', () => ({
  measurePlatformVolumeSizesAction: vi.fn(),
  removePlatformVolumeAction: vi.fn()
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const statusWith = (text: string) => {
  const status = screen.getAllByRole('status').find(element => element.textContent?.includes(text))
  if (!status) throw new Error(`No status says "${text}"`)
  return status
}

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

const container: PlatformContainer = {
  id: 'c1',
  shortId: 'c1',
  names: ['immich'],
  image: 'immich:latest',
  imageId: 'image-id',
  command: '',
  createdAt: '2026-12-01T10:00:00Z',
  state: 'running',
  status: 'Up 2 hours',
  labels: {},
  managed: false,
  orphaned: false,
  applicationId: null,
  component: null,
  ports: [],
  networks: []
}

describe('RuntimeVolumePageContent', () => {
  afterEach(() => {
    vi.mocked(measurePlatformVolumeSizesAction).mockReset()
    vi.mocked(removePlatformVolumeAction).mockReset()
    vi.mocked(toast).mockReset()
    router.push.mockReset()
  })

  it('shows where the volume lives, who owns it and how to measure it when it was never measured', () => {
    render(<RuntimeVolumePageContent details={details()} />)

    expect(screen.getByRole('heading', { level: 1, name: 'rebroid-app-1-data' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Volumes' })).toHaveAttribute('href', '/admin/docker/volumes')
    expect(screen.getByRole('link', { name: 'Pixel' })).toHaveAttribute('href', '/machines/android/app-1')
    expect(screen.getByText('/var/lib/docker/volumes/rebroid-app-1-data/_data')).toBeVisible()
    expect(screen.getByText(/Measuring scans every file/)).toHaveTextContent('Measure Docker volume sizes')
    expect(screen.getByRole('button', { name: 'Measure' })).toBeEnabled()
    expect(screen.getByText(/No container mounts this volume\./)).toBeVisible()
    expect(measurePlatformVolumeSizesAction).not.toHaveBeenCalled()
  })

  it('says why the last measurement failed and keeps the size measured before it', () => {
    render(
      <RuntimeVolumePageContent
        details={details({
          bytes: 2048,
          measuredAt: '2026-12-10T10:00:00Z',
          state: 'failed',
          failure: { reason: 'Docker could not mount this volume: no such file', failedAt: '2026-12-13T10:00:00Z' }
        })}
      />
    )

    expect(statusWith("Couldn't measure this volume")).toHaveTextContent(
      'Docker could not mount this volume: no such file'
    )
    expect(screen.getByText('Last measured size')).toBeVisible()
    expect(screen.getAllByText('2.00 KB').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Measure again' })).toBeEnabled()
  })

  it('measures this volume on request and refreshes the page until it is done', async () => {
    vi.mocked(measurePlatformVolumeSizesAction).mockResolvedValue(actionOk({ queued: true, volumeCount: 1 }))
    render(<RuntimeVolumePageContent details={details()} />)

    fireEvent.click(screen.getByRole('button', { name: 'Measure' }))

    expect(measurePlatformVolumeSizesAction).toHaveBeenCalledWith(['rebroid-app-1-data'])
    await waitFor(() => expect(statusWith('Measurement may take a few minutes')).toBeVisible())
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
  })

  it('says in a notification that a measurement started here failed, but not that an earlier one did', async () => {
    const failure = { reason: 'The volume could not be opened.' } as PlatformVolumeSize['failure']
    vi.mocked(measurePlatformVolumeSizesAction).mockResolvedValue(actionOk({ queued: true, volumeCount: 1 }))
    const { rerender } = render(<RuntimeVolumePageContent details={details({ state: 'failed', failure })} />)
    expect(toast).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Measure' }))
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    rerender(<RuntimeVolumePageContent details={details({ state: 'measuring' })} />)
    rerender(<RuntimeVolumePageContent details={details({ state: 'failed', failure })} />)
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      title: "Couldn't measure this volume",
      description: 'The volume could not be opened.',
      variant: 'danger'
    })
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

  it('shows a volume of another host without a device or a size, and removes it only there', async () => {
    const hostId = '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'
    vi.mocked(removePlatformVolumeAction).mockResolvedValue(actionOk({ id: 'data', removed: true }))
    render(
      <RuntimeVolumePageContent
        hostName='Lab'
        details={{
          ...details(
            { state: 'unavailable' },
            { name: 'data', managed: false, applicationId: null, applicationName: null, profile: null }
          ),
          hostId,
          relatedContainers: [container]
        }}
      />
    )

    expect(screen.getByText('Sizes are measured only on the machine Rebroid runs on.')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Measure/ })).toBeNull()
    expect(screen.queryByText('Volume sizes are unavailable')).toBeNull()
    expect(screen.queryByText('Not measured')).toBeNull()
    expect(screen.queryByText('Device')).toBeNull()
    for (const link of screen.getAllByRole('link', { name: 'immich' }))
      expect(link).toHaveAttribute('href', `/admin/docker/containers/${hostId}/c1`)
    expect(screen.getByRole('link', { name: 'Inspect' })).toHaveAttribute(
      'href',
      `/admin/docker/volumes/${hostId}/data/inspect`
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove volume' }))

    await waitFor(() => expect(removePlatformVolumeAction).toHaveBeenCalledExactlyOnceWith({ hostId, id: 'data' }))
  })

  it('keeps the dialog open and lets the user try again when removal fails', async () => {
    vi.mocked(removePlatformVolumeAction).mockResolvedValue(
      actionError({ code: 'conflict', message: 'This volume is being measured.' })
    )
    render(<RuntimeVolumePageContent details={details({}, { orphaned: true })} />)

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove volume' }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'danger' })))
    expect(within(dialog).getByRole('button', { name: 'Remove volume' })).toBeEnabled()
    expect(router.push).not.toHaveBeenCalled()
  })

  it('leaves out panels that have nothing to show and covers a password in the driver options', () => {
    const { rerender } = render(<RuntimeVolumePageContent details={{ ...details({}, { labels: {} }), inspect: {} }} />)
    expect(screen.queryByRole('region', { name: 'Labels' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Driver options' })).toBeNull()

    rerender(
      <RuntimeVolumePageContent
        details={{ ...details(), inspect: { Options: { type: 'cifs', password: 'swordfish' } } }}
      />
    )
    const options = screen.getByRole('region', { name: 'Driver options' })
    expect(options).toHaveTextContent('cifs')
    expect(options).not.toHaveTextContent('swordfish')
    fireEvent.click(within(options).getByRole('button', { name: 'Show password' }))
    expect(options).toHaveTextContent('swordfish')
  })

  it('shows the raw inspect output on the Inspect tab', () => {
    render(
      <RuntimeVolumePageContent
        details={details()}
        view='inspect'
      />
    )

    expect(screen.getByText('Everything Docker reports about this volume.')).toBeVisible()
  })
})

describe('readVolumeInspect', () => {
  it('reads the mountpoint and string driver options, ignoring anything else', () => {
    expect(readVolumeInspect({ Mountpoint: '/data', Options: { o: 'bind', size: 4 } })).toEqual({
      mountpoint: '/data',
      options: { o: 'bind' }
    })
    expect(readVolumeInspect(null)).toEqual({ mountpoint: null, options: {} })
  })
})
