import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { pollingQueryKey } from '@/hooks/use-polling-query'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { recentAppsQueryName } from '@/shared/model/recent-apps/recent-apps'
import { ShellUserProvider } from '@/shared/model/shell-user-context'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { stubViewport } from '@/shared/testing/viewport'
import { previewDetail } from '../admin/raw-machines-preview'
import { MachinePageLoading } from './machine-page-loading'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

const { hostId, uuid } = previewDetail.machine
let section = ''
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useParams: () => ({ hostId, uuid }),
  usePathname: () => `/machines/vm/${hostId}/${uuid}${section}`,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() })
}))

type State = VirtualMachineDetailRead['machine']['state']
type Known = { listed?: State; recent?: State; ownerUserId?: string }

const renderLoading = ({ listed, recent, ownerUserId = 'ada' }: Known, isPlatformAdmin = true) => {
  const client = new QueryClient()
  const machineIn = (state: State) => ({ ...previewDetail.machine, displayName: 'Build server', ownerUserId, state })
  if (listed)
    client.setQueryData(virtualMachineListQueryKey, { hosts: [previewDetail.host], machines: [machineIn(listed)] })
  if (recent) {
    const target = { machine: machineIn(recent), host: previewDetail.host }
    client.setQueryData(pollingQueryKey(recentAppsQueryName), [
      { id: 'vm', vm: { hostId, uuid }, machine: { kind: 'vm', target } }
    ])
  }
  render(
    <QueryClientProvider client={client}>
      <ShellUserProvider
        user={{
          id: 'ada',
          name: 'Ada',
          avatarDataUrl: null,
          isPlatformAdmin,
          permissions: { 'virtual-machines:view': true }
        }}
      >
        <FeatureFlagsProvider manifest={null}>
          <TooltipProvider>
            <MachinePageLoading />
          </TooltipProvider>
        </FeatureFlagsProvider>
      </ShellUserProvider>
    </QueryClientProvider>
  )
  return screen.getByRole('complementary', { hidden: true })
}

beforeEach(() => {
  section = ''
  stubViewport('desktop')
})
afterEach(() => vi.unstubAllGlobals())

it.each([
  ['runs, says the list', { listed: 'running' }, true],
  ['runs, says the sidebar', { recent: 'running' }, true],
  ['stopped', { listed: 'shutoff', recent: 'running' }, false],
  ['belongs to someone else', { listed: 'running', ownerUserId: 'jan' }, false],
  ['is in no list', {}, false]
] as const)('holds a place for the screen only where one will show: a machine that %s', (_, lists, shown) => {
  const pane = renderLoading(lists)
  if (shown) expect(pane).not.toHaveClass('lg:hidden')
  else expect(pane).toHaveClass('lg:hidden')
})

it('shows what a list knows of the machine at once, and lets nobody change it yet', () => {
  renderLoading({ listed: 'shutoff' })
  expect(screen.getAllByRole('heading', { level: 1, name: 'Build server' })[0]).toBeVisible()
  expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent(previewDetail.host.name)
  expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled()
  expect(screen.getByRole('switch')).toHaveAttribute('aria-disabled', 'true')
})

it('has the tabs of the account before the machine is known', () => {
  section = '/hardware'
  renderLoading({})
  const tab = screen.getByRole('link', { name: 'Hardware' })
  expect(tab).toHaveAttribute('href', `/machines/vm/${hostId}/${uuid}/hardware`)
  expect(tab).toHaveAttribute('aria-current', 'page')
})

it('names no tab that the account may not open', () => {
  renderLoading({}, false)
  expect(screen.getAllByRole('link', { name: /Overview|Hardware|Activity|Console/ })).toHaveLength(1)
})
