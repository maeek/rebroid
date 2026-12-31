import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cancelPlatformVolumeSizeMeasurementAction,
  measurePlatformVolumeSizesAction,
  removePlatformVolumesAction
} from '@/server/orchestrator/platform/volume-actions'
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

describe('RuntimeVolumesSection', () => {
  beforeEach(() => openAddress('/admin/docker/volumes'))
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.mocked(measurePlatformVolumeSizesAction).mockReset()
    vi.mocked(cancelPlatformVolumeSizeMeasurementAction).mockReset()
    vi.mocked(removePlatformVolumesAction).mockReset()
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
})
