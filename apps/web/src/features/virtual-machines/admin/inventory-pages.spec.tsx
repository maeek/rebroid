// @vitest-environment jsdom

import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewEmptyVolumes, previewNetworkReads, previewPoolReads, previewVolumes } from './inventory-preview'
import { NetworksPageClient } from './networks-page-client'
import { StoragePoolsPageClient } from './storage-pools-page-client'
import { VolumesPageClient } from './volumes-page-client'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  usePathname: () => '/virtual-machines/networks',
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))

const row = (name: string) => {
  const found = screen
    .getAllByRole('row')
    .find(candidate => candidate.hasAttribute('data-grid-row-index') && within(candidate).queryByText(name))
  if (!found) throw new Error(`Row ${name} not found`)
  return found
}
const rowNames = () =>
  screen
    .getAllByRole('row')
    .filter(candidate => candidate.hasAttribute('data-grid-row-index'))
    .map(candidate => candidate.textContent ?? '')

const wrap = { wrapper: QueryClientWrapper }

describe('NetworksPageClient', () => {
  it('lists the networks of several hosts with their addresses and DHCP range', () => {
    render(<NetworksPageClient reads={previewNetworkReads} />, wrap)
    expect(rowNames()).toHaveLength(5)
    const first = row('isolated-lab')
    expect(within(first).getByText('10.20.0.1/24')).toBeTruthy()
    expect(within(first).getByText('Isolated')).toBeTruthy()
    expect(within(row('host-bridge')).getByText('br0')).toBeTruthy()
    expect(screen.getAllByText('192.168.122.2 – 192.168.122.254').length).toBeGreaterThan(0)
  })

  it('says a host is stale, unknown or unreadable instead of showing its rows', () => {
    render(<NetworksPageClient reads={previewNetworkReads} />, wrap)
    expect(screen.getByText(/Host Lab 2 is unreachable\. States are from/)).toBeTruthy()
    expect(screen.getByText('Host Lab 3 is connecting. Its machines are not known yet.')).toBeTruthy()
    expect(screen.getByText('Host Lab 4 could not be read. Its list is not shown.')).toBeTruthy()
    expect(rowNames().some(text => text.includes('Lab 3') || text.includes('Lab 4'))).toBe(false)
  })

  it('opens already filtered to the host in ?host= and ignores an unknown one', () => {
    const { unmount } = render(
      <NetworksPageClient
        reads={previewNetworkReads}
        host='lab-1'
      />,
      wrap
    )
    expect(rowNames()).toHaveLength(2)
    expect(rowNames().every(text => text.includes('Lab 1'))).toBe(true)
    unmount()
    render(
      <NetworksPageClient
        reads={previewNetworkReads}
        host='gone'
      />,
      wrap
    )
    expect(rowNames()).toHaveLength(5)
  })

  it('shows the load failure when the hosts could not be read', () => {
    render(<NetworksPageClient requestId='req-1' />, wrap)
    expect(screen.getByText('Could not load the networks')).toBeTruthy()
  })
})

describe('StoragePoolsPageClient', () => {
  it('draws each pool capacity as a resource bar and warns on a nearly full pool', () => {
    render(<StoragePoolsPageClient reads={previewPoolReads} />, wrap)
    const meters = screen.getAllByRole('meter')
    expect(meters.length).toBe(4)
    const fast = within(row('fast')).getByRole('meter')
    expect(fast.getAttribute('aria-valuenow')).toBe('96')
    expect(fast.firstElementChild?.className).toContain('bg-warning')
    const standard = within(row('empty')).getByRole('meter')
    expect(standard.getAttribute('aria-valuenow')).toBe('0')
    expect(within(row('empty')).getByText('0 B of 100 GB · 100 GB free')).toBeTruthy()
  })

  it('leaves the bar out of a pool with no capacity', () => {
    render(<StoragePoolsPageClient reads={previewPoolReads} />, wrap)
    expect(within(row('offline')).queryByRole('meter')).toBeNull()
  })

  it('notes the stale and unknown hosts and opens a pool on a row click', () => {
    render(<StoragePoolsPageClient reads={previewPoolReads} />, wrap)
    expect(screen.getByText(/Host Lab 2 is unreachable\. States are from/)).toBeTruthy()
    expect(screen.getByText('Host Lab 3 is connecting. Its machines are not known yet.')).toBeTruthy()
    fireEvent.click(within(row('fast')).getByText('fast'))
    expect(push).toHaveBeenCalledWith('/virtual-machines/storage-pools/local/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d')
  })

  it('filters to one host from ?host=', () => {
    render(
      <StoragePoolsPageClient
        reads={previewPoolReads}
        host='lab-2'
      />,
      wrap
    )
    expect(rowNames()).toHaveLength(1)
  })
})

describe('VolumesPageClient', () => {
  it('lists the pool, its details and its volumes', () => {
    render(<VolumesPageClient data={previewVolumes} />, wrap)
    expect(screen.getByRole('heading', { name: 'default' })).toBeTruthy()
    expect(within(row('win11-test.qcow2')).getByText('128 GB')).toBeTruthy()
    expect(within(row('win11-test.qcow2')).getByText('96 GB')).toBeTruthy()
    expect(within(row('unreadable.img')).getAllByText('—').length).toBe(3)
  })

  it('says so for an empty pool', () => {
    render(<VolumesPageClient data={previewEmptyVolumes} />, wrap)
    expect(screen.getByText('No volumes')).toBeTruthy()
  })

  it('notes a stale host above the last known volumes', () => {
    const stale = {
      ...previewVolumes,
      volumes: { ...previewVolumes.volumes, host: previewNetworkReads[2].list?.host ?? previewVolumes.volumes.host }
    }
    render(<VolumesPageClient data={stale} />, wrap)
    expect(screen.getByText(/Host Lab 2 is unreachable\. States are from/)).toBeTruthy()
    expect(rowNames()).toHaveLength(4)
  })

  it('shows the load failure', () => {
    render(<VolumesPageClient requestId='req-1' />, wrap)
    expect(screen.getByText('Could not load the volumes')).toBeTruthy()
  })
})
