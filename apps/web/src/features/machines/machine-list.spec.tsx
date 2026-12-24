import type { ComponentProps } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { externalDeviceSearchArtwork } from '@/shared/contracts/workspace-search'
import { pagePath } from '@/shared/navigation/path'
import { WorkspaceSearchContext } from '@/shared/ui/workspace-search/search-context'
import { MachineList } from './machine-list'
import type { InventoryDevice, InventoryKind } from '@/shared/model/machines/machine-inventory'

const navigation = vi.hoisted(() => ({ refresh: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: navigation.refresh }),
  useSearchParams: () => navigation.params
}))

const machinesOf = (count: number): InventoryDevice[] =>
  Array.from({ length: count }, (_, index) => ({
    kind: 'vm',
    id: `machine-${index + 1}`,
    name: `Machine ${index + 1}`,
    ownerUserId: 'me'
  }))
const kindOf = (machines: InventoryDevice[], failed = false): InventoryKind<InventoryDevice> => ({
  id: 'vm',
  model: {
    href: () => pagePath('/machines'),
    running: () => false,
    matchesStatus: () => true,
    matchesSearch: () => true,
    artwork: () => externalDeviceSearchArtwork,
    keywords: () => []
  },
  pageParam: 'vmPage',
  shown: true,
  all: machines,
  rows: machines,
  failed,
  selectable: true,
  detail: () => '',
  ratio: () => undefined,
  row: machine => <li key={machine.id}>{machine.name}</li>,
  tile: machine => <li key={machine.id}>{machine.name}</li>
})
const show = (overrides: Partial<ComponentProps<typeof MachineList>> = {}) =>
  render(
    <TooltipProvider>
      <WorkspaceSearchContext.Provider
        value={{ register: () => () => {}, open: vi.fn(), host: null, gridReaders: new Map() }}
      >
        <MachineList
          kinds={[kindOf(machinesOf(2))]}
          openedAt={{}}
          userId='me'
          canFilterByOwner={false}
          addable={[]}
          selection={{ active: false, count: 0, start: vi.fn(), end: vi.fn(), disabled: false }}
          selectionActions={null}
          headerActions={null}
          onRetry={async () => {}}
          refreshResult={{ version: 1, succeeded: true }}
          {...overrides}
        />
      </WorkspaceSearchContext.Provider>
    </TooltipProvider>
  )

beforeEach(() => {
  navigation.params = new URLSearchParams()
  navigation.refresh.mockClear()
})

it('places the given page and selection actions around the machines of each kind', () => {
  const end = vi.fn()
  show({
    headerActions: <button type='button'>Import</button>,
    selection: { active: true, count: 2, start: vi.fn(), end, disabled: false },
    selectionActions: <button type='button'>Start both</button>
  })
  const results = screen.getByRole('region', { name: 'Device results' })
  expect(within(results).getByText('Machine 2')).toBeVisible()
  expect(within(results).getByText('2 selected')).toBeVisible()
  expect(within(results).getByRole('button', { name: 'Start both' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Import' })).toBeVisible()
  fireEvent.click(within(results).getByRole('button', { name: 'Done' }))
  expect(end).toHaveBeenCalledTimes(1)
})

it('refreshes the page and the kinds on Retry', async () => {
  const onRetry = vi.fn(async () => {})
  show({ kinds: [kindOf([], true)], onRetry })
  expect(screen.getByText('Virtual machines could not be loaded')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(onRetry).toHaveBeenCalledTimes(1))
  expect(navigation.refresh).toHaveBeenCalledTimes(1)
})

it('shows the page of a kind that its own search parameter names', () => {
  navigation.params = new URLSearchParams({ view: 'list', vmPage: '2' })
  show({ kinds: [kindOf(machinesOf(31))] })
  expect(screen.getAllByRole('listitem').filter(row => row.textContent.startsWith('Machine '))).toHaveLength(1)
  expect(screen.getByText('Page 2 of 2')).toBeVisible()
})
