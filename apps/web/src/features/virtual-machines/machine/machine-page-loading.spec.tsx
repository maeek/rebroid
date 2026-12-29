import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useParams: () => ({ hostId, uuid }),
  usePathname: () => `/machines/vm/${hostId}/${uuid}`
}))

type State = VirtualMachineDetailRead['machine']['state']
const renderLoading = ({ listed, recent }: { listed?: State; recent?: { state: State; canViewScreen: boolean } }) => {
  const client = new QueryClient()
  if (listed)
    client.setQueryData(virtualMachineListQueryKey, {
      hosts: [],
      machines: [{ ...previewDetail.machine, state: listed }]
    })
  if (recent) client.setQueryData(pollingQueryKey(recentAppsQueryName), [{ id: 'vm', vm: { hostId, uuid, ...recent } }])
  render(
    <QueryClientProvider client={client}>
      <ShellUserProvider user={{ name: 'Ada', avatarDataUrl: null, isPlatformAdmin: true }}>
        <FeatureFlagsProvider manifest={null}>
          <MachinePageLoading />
        </FeatureFlagsProvider>
      </ShellUserProvider>
    </QueryClientProvider>
  )
  return screen.getByRole('complementary', { hidden: true })
}

beforeEach(() => stubViewport('desktop'))
afterEach(() => vi.unstubAllGlobals())

it.each([
  ['runs, says the list', { listed: 'running' }, true],
  ['runs, says the sidebar', { recent: { state: 'running', canViewScreen: true } }, true],
  ['stopped', { listed: 'shutoff', recent: { state: 'running', canViewScreen: true } }, false],
  ['belongs to someone else', { listed: 'running', recent: { state: 'running', canViewScreen: false } }, false],
  ['is in no list', {}, false]
] as const)('holds a place for the screen only where one will show: a machine that %s', (_, lists, shown) => {
  const pane = renderLoading(lists)
  if (shown) expect(pane).not.toHaveClass('lg:hidden')
  else expect(pane).toHaveClass('lg:hidden')
})
