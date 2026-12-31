import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { MachineWorkflows } from './machine-workflows'

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/machines/vm/lab/web/workflows',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-run-actions', () => ({ runOnMachineAction: vi.fn() }))

const machine = { hostId: 'lab', uuid: 'web', ownerUserId: 'ada' }
const onAdopt = vi.fn()

const renderTab = (props: Partial<Parameters<typeof MachineWorkflows>[0]> = {}) =>
  render(
    <MachineWorkflows
      machine={machine}
      mine
      access={{ canViewFullTrace: true, canTrySteps: false }}
      onAdopt={onAdopt}
      {...props}
    />,
    { wrapper: QueryClientWrapper }
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockImplementation(async (url: string) =>
    url.includes('runnable-options')
      ? [
          { id: 'nightly', name: 'Nightly restart', machineInputs: [] },
          { id: 'morning', name: 'Morning start', machineInputs: [] }
        ]
      : { items: [], total: 0, pageSize: 25 }
  )
})

it('says why an administrator cannot run workflows on the machine of another account', () => {
  renderTab({ mine: false })
  expect(screen.getByText('This machine belongs to another account')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Run workflow' })).toBeNull()
  expect(getBff).not.toHaveBeenCalled()
})
