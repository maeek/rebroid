import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { readFilters } from '@/shared/model/machines/machine-inventory'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { withIntl } from '@/test/intl-provider'
import { useVirtualMachineInventory } from './use-virtual-machine-inventory'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { InventorySelection } from '@/shared/model/machines/machine-inventory'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'

vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn() }))

const now = Date.now()
const listOf = (name: string): VirtualMachineList => ({
  hosts: [],
  machines: [
    { hostId: 'lab', uuid: 'u-1', name, state: 'running', tags: [] }
  ] as unknown as VirtualMachineList['machines']
})
const readAt = (name: string, loadedAt: number): VirtualMachineInventory => ({
  status: 'ready',
  abilities: virtualMachineAbilities({}, true),
  list: listOf(name),
  ownerNames: {},
  loadedAt
})
const selection: InventorySelection = {
  active: false,
  ids: new Set(),
  toggle: vi.fn(),
  start: vi.fn(),
  end: vi.fn()
}

let client: QueryClient
const Intl = withIntl('en')
const cached = () => client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)?.machines[0]?.name
const show = (inventory: VirtualMachineInventory) =>
  renderHook(
    (props: { inventory: VirtualMachineInventory }) =>
      useVirtualMachineInventory({
        ...props,
        filters: readFilters(new URLSearchParams()),
        userId: 'admin',
        showOwner: false,
        selection
      }).all.map(item => item.name),
    {
      initialProps: { inventory },
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>
          <Intl>{children}</Intl>
        </QueryClientProvider>
      )
    }
  )

beforeEach(() => {
  client = new QueryClient()
  vi.mocked(useStreamLive).mockReturnValue(false)
})

it('shows what the server read until something newer is known', async () => {
  const { result, rerender } = show(readAt('first', now))
  expect(result.current).toEqual(['first'])
  rerender({ inventory: readAt('second', now + 1_000) })
  await waitFor(() => expect(result.current).toEqual(['second']))
  rerender({ inventory: readAt('older', now) })
  expect(cached()).toBe('second')
})

it('keeps the live list over a read from a server whose clock is ahead, and after the stream dropped', () => {
  vi.mocked(useStreamLive).mockReturnValue(true)
  client.setQueryData(virtualMachineListQueryKey, listOf('live'))
  const read = readAt('read earlier', now + 3_600_000)
  const { result, rerender } = show(read)
  expect(result.current).toEqual(['live'])
  expect(cached()).toBe('live')

  vi.mocked(useStreamLive).mockReturnValue(false)
  rerender({ inventory: read })
  expect(cached()).toBe('live')
})
