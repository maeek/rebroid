import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { StoragePageClient } from './page-client'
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

beforeEach(() => {
  vi.mocked(getBff).mockReset()
  vi.mocked(sendBff).mockReset()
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
