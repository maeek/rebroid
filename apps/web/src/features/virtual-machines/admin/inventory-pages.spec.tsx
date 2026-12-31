// @vitest-environment jsdom

import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openAddress } from '@/shared/testing/address-search-params'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewPoolReads, previewVolumes } from './inventory-preview'
import { StoragePoolsPageClient } from './storage-pools-page-client'
import { VolumesPageClient } from './volumes-page-client'

const push = vi.fn()
const refresh = vi.fn()
vi.mock('next/navigation', async () => ({
  useParams: () => ({}),
  usePathname: () => '/admin/virtual-machines/networks',
  useRouter: () => ({ push, refresh, replace: vi.fn() }),
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
}))

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))

const poolActions = vi.hoisted(() => {
  const ok = { ok: true, data: {}, requestId: 'r' }
  const everyItem = async (items: unknown[]) => ({ ...ok, data: items.map(() => ok) })
  return {
    activateStoragePoolsAction: vi.fn(everyItem),
    deactivateStoragePoolsAction: vi.fn(everyItem),
    setStoragePoolsAutostartAction: vi.fn(everyItem),
    removeStoragePoolAction: vi.fn(async () => ok),
    approveGuestToolsAction: vi.fn(async () => ok),
    downloadGuestToolsAction: vi.fn(async () => ({ ...ok, data: { volume: 'virtio-win.iso', sizeBytes: 1 } })),
    removeVolumesAction: vi.fn((_hostId: string, _poolUuid: string, names: string[]) => everyItem(names))
  }
})
vi.mock('@/server/orchestrator/virtual-machines/actions/storage-pool-actions', () => poolActions)

const networkActions = vi.hoisted(() => ({
  removeVirtualMachineNetworksAction: vi.fn(),
  restartVirtualMachineNetworksAction: vi.fn(),
  setVirtualMachineNetworkAutostartAction: vi.fn(async () => ({ ok: true, data: {}, requestId: 'r' })),
  startVirtualMachineNetworksAction: vi.fn(),
  stopVirtualMachineNetworksAction: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/network-actions', () => networkActions)

const row = (name: string) => {
  const found = screen
    .getAllByRole('row')
    .find(candidate => candidate.hasAttribute('data-grid-row-index') && within(candidate).queryByText(name))
  if (!found) throw new Error(`Row ${name} not found`)
  return found
}

const wrap = { wrapper: QueryClientWrapper }

beforeEach(() => {
  vi.clearAllMocks()
  openAddress()
})

describe('StoragePoolsPageClient', () => {
  it('leaves the capacity empty for a pool with none', () => {
    render(<StoragePoolsPageClient source={{ value: { ok: true, data: previewPoolReads } }} />, wrap)
    expect(within(row('offline')).getAllByText('--').length).toBeGreaterThan(0)
  })
})

describe('VolumesPageClient', () => {
  it('starts a stopped pool and keeps Remove for it only', () => {
    const inactive = previewVolumes.pool && { ...previewVolumes.pool, state: 'inactive' as const }
    render(<VolumesPageClient data={{ ...previewVolumes, pool: inactive ?? null }} />, wrap)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(poolActions.activateStoragePoolsAction).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Remove storage' }).hasAttribute('disabled')).toBe(false)
  })

  it('cannot remove a running pool', () => {
    render(<VolumesPageClient data={previewVolumes} />, wrap)
    expect(screen.getByRole('button', { name: 'Remove storage' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByText('Stop it before removing it.')).toBeTruthy()
  })
})
