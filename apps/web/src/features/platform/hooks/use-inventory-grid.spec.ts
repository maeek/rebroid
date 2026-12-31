import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { platformNetworksGridResult } from '@/shared/model/platform/platform-grid-utils'
import { openAddress } from '@/shared/testing/address-search-params'
import { useInventoryGrid } from './use-inventory-grid'
import type { DockerInventory, PlatformNetwork } from '@/shared/contracts/platform'

vi.mock('next/navigation', async () => ({
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
}))

const network = (name: string, driver: string) => ({
  hostId: 'local',
  hostName: 'This host',
  id: name,
  shortId: name,
  name,
  driver,
  scope: 'local',
  managed: false,
  containers: [],
  subnets: [],
  gateways: []
})
const inventory = {
  rows: [network('app', 'bridge'), network('mesh', 'overlay'), network('web', 'bridge')],
  hosts: [{ id: 'local', name: 'This host' }],
  unavailableHosts: []
} as unknown as DockerInventory<PlatformNetwork>
const show = () => renderHook(() => useInventoryGrid({ inventory }, platformNetworksGridResult)).result
const names = ({ current }: ReturnType<typeof show>) => current.grid.items.map(({ name }) => name)

beforeEach(() => openAddress('/admin/docker/networks'))

it('shows a shared address with its filters, its search and its order', () => {
  openAddress('/admin/docker/networks?driver=bridge&q=we&sort=name%3Adesc')
  expect(names(show())).toEqual(['web'])
  openAddress('/admin/docker/networks?driver=bridge&sort=name%3Adesc')
  const list = show()
  expect(names(list)).toEqual(['web', 'app'])
  // The choices come from every row and not only from those on screen.
  expect(list.current.grid.facets.drivers).toEqual(['bridge', 'overlay'])
})

it('keeps every choice in the address, and leaves out what is off', () => {
  const list = show()
  act(() => list.current.changeQuery({ driver: 'bridge', ownership: 'all', trait: 'all' }))
  act(() => list.current.changeQuery({ sort: 'name:desc' }))
  act(() => list.current.search.onSubmit('web'))
  expect(names(list)).toEqual(['web'])
  expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
    driver: 'bridge',
    sort: 'name:desc',
    q: 'web'
  })
  act(() => list.current.changeQuery({ driver: undefined }))
  expect(list.current.query.driver).toBeUndefined()
  expect(new URLSearchParams(window.location.search).has('driver')).toBe(false)
})
