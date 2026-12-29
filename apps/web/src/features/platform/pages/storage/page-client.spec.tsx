import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { StoragePageClient } from './page-client'
import { StoragePageSkeleton } from './page-skeleton'
import type { StoragePlace, StorageState } from '@rebroid/core/contracts/storage'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/system/storage'
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const gib = 1024 ** 3
const place = (id: StoragePlace['id'], change: Partial<StoragePlace> = {}): StoragePlace => ({
  id,
  path: `/app/${id}`,
  holder: { type: 'volume', volume: `rebroid_${id}`, hostPath: `/var/lib/docker/volumes/rebroid_${id}/_data` },
  size: { state: 'measured', bytes: 2 * gib },
  diskId: '1',
  ...change
})
const state: StorageState = {
  settings: { minimumFreeGb: null },
  disks: [{ id: '1', freeBytes: 120 * gib, totalBytes: 500 * gib, minimumBytes: 10 * gib }],
  places: [place('data'), place('web'), place('uploads'), place('backups'), place('keys')],
  engine: {
    dataRoot: '/var/lib/docker',
    storageDriver: 'overlayfs',
    volumes: [
      { kind: null, count: 1, bytes: 0, unmeasured: 1 },
      { kind: 'android', count: 3, bytes: 40 * gib, unmeasured: 1 }
    ]
  }
}
const open = (initialState: StorageState | null = state) =>
  render(<StoragePageClient initialState={initialState} />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={new QueryClient()}>
        <FeatureFlagsProvider manifest={null}>{children}</FeatureFlagsProvider>
      </QueryClientProvider>
    )
  })
const section = (name: string) => screen.getByRole('region', { name })
const save = () => screen.getByRole('button', { name: /^Save/ })

beforeEach(() => {
  vi.mocked(getBff).mockReset()
  vi.mocked(sendBff).mockReset()
})

it('shows where everything is on the server and how much it takes', () => {
  open()
  expect(within(section('Disk')).getByText('120 GB free')).toBeVisible()
  expect(screen.getByRole('meter')).toHaveAttribute('aria-valuetext', '380 GB of 500 GB used')
  const files = section("Rebroid's own files")
  expect(within(files).getByText('/var/lib/docker/volumes/rebroid_backups/_data')).toBeVisible()
  expect(within(files).getAllByText('2 GB')).toHaveLength(5)

  const volumes = section('Data of machines and containers')
  expect(within(volumes).getByText('/var/lib/docker')).toBeVisible()
  expect(within(volumes).getByText('Device profiles')).toBeVisible()
  expect(within(volumes).getByText('40 GB')).toBeVisible()
  expect(within(volumes).getByText('3 volumes. 1 was never measured and is not in the size.')).toBeVisible()
  expect(within(volumes).getByText('Not measured')).toBeVisible()
})

it('warns of files that only the container holds and of a full disk', () => {
  open({
    ...state,
    disks: [{ ...state.disks[0], freeBytes: gib }],
    places: [place('data', { holder: { type: 'container' } })]
  })
  expect(screen.getByText(/^Only in the container, at \/app\/data\./)).toBeVisible()
  expect(screen.getByText('New work is refused')).toBeVisible()
})

it('says which places lie on which disk when there are several', () => {
  open({
    ...state,
    disks: [state.disks[0], { ...state.disks[0], id: '2' }],
    places: [place('data'), place('backups', { diskId: '2', holder: { type: 'folder', hostPath: '/mnt/nas' } })]
  })
  expect(within(section('Disks')).getByText('Holds: Backups')).toBeVisible()
  expect(screen.getByText('/mnt/nas')).toBeVisible()
})

it('reads a size that takes long again', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    vi.mocked(getBff).mockResolvedValue({ ...state, places: [place('uploads')] })
    open({ ...state, places: [place('uploads', { size: { state: 'measuring' } })] })
    expect(screen.getByText('Measuring…')).toBeVisible()
    await vi.advanceTimersByTimeAsync(3_100)
    expect(await screen.findByText('2 GB')).toBeVisible()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(getBff).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})

it('keeps the rest of the page without the engine', () => {
  const { unmount } = open({ ...state, engine: null, engineUnavailable: 'container_engine_unavailable' })
  expect(screen.getByText(/^The container engine does not answer/)).toBeVisible()
  expect(within(section("Rebroid's own files")).getByText('Backups')).toBeVisible()
  unmount()
  open({ ...state, engine: null, engineUnavailable: 'feature_unsupported' })
  expect(screen.queryByText('Data of machines and containers')).toBeNull()
})

it('changes how much space stays free', async () => {
  vi.mocked(sendBff).mockResolvedValue({ ...state, settings: { minimumFreeGb: 50 } })
  open()
  fireEvent.click(screen.getByRole('radio', { name: 'Set amount' }))
  const amount = screen.getByRole('spinbutton', { name: 'At least' })
  fireEvent.change(amount, { target: { value: '0' } })
  expect(save()).toBeDisabled()
  fireEvent.change(amount, { target: { value: '50' } })
  fireEvent.click(save())
  await waitFor(() => expect(sendBff).toHaveBeenCalledWith('/api/bff/platform/storage', { minimumFreeGb: 50 }, 'PATCH'))
})

it('shows what it knows while the page loads', () => {
  render(<StoragePageSkeleton />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={new QueryClient()}>
        <FeatureFlagsProvider manifest={null}>{children}</FeatureFlagsProvider>
      </QueryClientProvider>
    )
  })
  expect(screen.getByRole('heading', { name: 'Storage' })).toBeVisible()
  expect(screen.getByText('APK library')).toBeVisible()
  expect(screen.queryByRole('meter')).toBeNull()
  expect(getBff).not.toHaveBeenCalled()
})
