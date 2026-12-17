import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { WorkspaceSearchContext, type RegisteredScope } from '@/shared/ui/workspace-search/search-context'
import { InventoryPreview } from './inventory-preview'

const navigation = vi.hoisted(() => ({ refresh: vi.fn(), params: new URLSearchParams() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: navigation.refresh }),
  useSearchParams: () => navigation.params
}))
const inventory = (partial = false, enrollOnly = false, onRegister = (_scope: RegisteredScope) => () => {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
      <TooltipProvider>
        <WorkspaceSearchContext.Provider
          value={{ register: onRegister, open: vi.fn(), host: null, gridReaders: new Map() }}
        >
          <InventoryPreview
            partial={partial}
            enrollOnly={enrollOnly}
          />
        </WorkspaceSearchContext.Provider>
      </TooltipProvider>
    </QueryClientProvider>
  )
beforeEach(() => {
  navigation.params = new URLSearchParams()
})
it('shows virtual and external devices in one gallery and keeps tile actions in the context menu', async () => {
  navigation.params = new URLSearchParams({ q: 'warehouse scanner' })
  inventory()
  const results = screen.getByRole('region', { name: 'Device results' })
  expect(
    within(results)
      .getAllByRole('heading')
      .map(heading => heading.textContent)
  ).toEqual(['All machines'])
  const tile = within(results).getByRole('link', { name: 'Open Warehouse scanner' })
  expect(tile).toBeVisible()
  expect(within(results).queryByRole('button', { name: 'Actions for Warehouse scanner' })).toBeNull()
  expect(within(results).queryByRole('link', { name: 'Open live screen' })).toBeNull()
  fireEvent.contextMenu(tile)
  expect(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Open live screen' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/viewer\/devices\/[^/]+$/)
  )
  expect(
    within(await screen.findByRole('menu', { name: 'Actions for Warehouse scanner' })).getByRole('menuitem', {
      name: 'Configuration'
    })
  ).toBeVisible()
  fireEvent.keyDown(screen.getByRole('menu', { name: 'Actions for Warehouse scanner' }), { key: 'Escape' })
  expect(within(results).getByRole('list', { name: 'Machines' })).toBeVisible()
  expect(within(results).getAllByText(/^External · /).length).toBeGreaterThan(0)
  expect(within(results).getByRole('link', { name: 'Open live screen — Warehouse scanner' })).toHaveAttribute(
    'href',
    expect.stringContaining('/machines/external/')
  )
  // Same-named devices keep distinct tile names through their identifier.
  expect(within(results).getByRole('link', { name: /^Open Warehouse scanner \(/ })).toHaveAttribute(
    'href',
    expect.stringContaining('/machines/external/')
  )
  expect(screen.getByRole('link', { name: 'Add device' })).toHaveAttribute('href', '/machines/new/android')
  expect(screen.queryByRole('radiogroup', { name: 'Management' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Filter & sort (1)' }))
  expect(within(screen.getByRole('dialog')).getByRole('radiogroup', { name: 'Management' })).toBeVisible()
})

it('previews APK matches across the inventory while retaining source and ownership filters', () => {
  navigation.params = new URLSearchParams({ q: 'unrelated', source: 'managed', owner: 'mine' })
  const register = vi.fn((_scope: RegisteredScope) => () => {})
  inventory(false, true, register)
  const [scope] = register.mock.calls[0]
  const search = scope.read().items!
  const results = search('org.warehouse.stocktake')
  expect(results).toHaveLength(1)
  expect(results[0].title).toBe('Warehouse scanner')
  expect(results[0].detail).toContain('Package · org.warehouse.stocktake')
  expect(results[0].href).toMatch(/^\/machines\/android\/[^/]+$/)
  expect(search('Lab phone')).toEqual([])
  expect(screen.getByRole('heading', { name: 'No matching devices' })).toBeVisible()
})
it('selects only managed targets and keeps external devices outside Stop/Delete operations', async () => {
  navigation.params = new URLSearchParams({ q: 'warehouse scanner' })
  inventory()
  fireEvent.click(screen.getByRole('button', { name: 'Select virtual devices' }))
  const openActions = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
    await screen.findByRole('menu', { name: 'Managed device actions' })
  }
  await openActions()
  expect(screen.getByRole('menuitem', { name: 'Stop 0 items' })).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('menuitem', { name: 'Delete 0 items' })).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Select all' }))
  expect(screen.getByText('2 selected')).toBeVisible()
  await openActions()
  expect(screen.getByRole('menuitem', { name: 'Stop 1 item' })).not.toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('menuitem', { name: 'Delete 2 items' })).not.toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clear selection' }))
  expect(screen.getByText('0 selected')).toBeVisible()
  // External devices cannot join a bulk action, so they step aside while selecting.
  expect(screen.getByRole('link', { name: /^Open Warehouse scanner \(/ })).toHaveAttribute('tabindex', '-1')
})
it('preserves usable devices on a missing source and offers retry', () => {
  inventory(true)
  expect(screen.getByText('External devices could not be loaded')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Open Warehouse scanner' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(navigation.refresh).toHaveBeenCalled()
})
it('takes an enroll-only operator directly to enrollment and keeps viewing restricted', () => {
  inventory(false, true)
  expect(screen.getByRole('link', { name: 'Connect existing device' })).toHaveAttribute(
    'href',
    '/machines/new/android?kind=external'
  )
  expect(screen.queryByRole('link', { name: 'Open live screen — Warehouse scanner' })).toBeNull()
})

it.each([true, false])('offers one recovery action when both sources fail (empty=%s)', empty => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
      <TooltipProvider>
        <InventoryPreview
          empty={empty}
          outage
        />
      </TooltipProvider>
    </QueryClientProvider>
  )
  expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1)
  expect(screen.queryByText('No devices yet')).toBeNull()
  expect(screen.getByText(empty ? 'Device list unavailable' : 'Device list could not be refreshed')).toBeVisible()
  expect(Boolean(screen.queryByRole('region', { name: 'Machines' }))).toBe(!empty)
})
