import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { runOnMachineAction } from '@/server/orchestrator/automations/automation-run-actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { MachineWorkflows } from './machine-workflows'
import type { AutomationRun } from '@/shared/contracts/automation'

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

it('reads the runs of this machine and starts a workflow for virtual machines on it', async () => {
  vi.mocked(runOnMachineAction).mockResolvedValue(actionOk({ id: 'run-1', status: 'queued' } as AutomationRun))
  renderTab()
  await waitFor(() =>
    expect(vi.mocked(getBff).mock.calls[0]?.[0]).toContain('/api/bff/virtual-machines/machines/lab/web/workflow-runs')
  )

  fireEvent.click(screen.getByRole('button', { name: 'Run workflow' }))
  await screen.findByDisplayValue('Nightly restart')
  expect(getBff).toHaveBeenCalledWith('/api/bff/automations/runnable-options?type=virtual-machine', expect.anything())
  fireEvent.click(screen.getAllByRole('button', { name: 'Run workflow' }).at(-1)!)

  await waitFor(() =>
    expect(runOnMachineAction).toHaveBeenCalledWith({
      id: 'nightly',
      input: {
        target: { kind: 'virtual-machine', hostId: 'lab', uuid: 'web' }
      }
    })
  )
  await waitFor(() => expect(window.location.search).toBe('?run=run-1'))
})

it('says that the account has no workflow to run', async () => {
  vi.mocked(getBff).mockImplementation(async (url: string) =>
    url.includes('runnable-options') ? [] : { items: [], total: 0, pageSize: 25 }
  )
  renderTab()
  fireEvent.click(await screen.findByRole('button', { name: 'Run workflow' }))
  expect(await screen.findByText('You have no workflows for virtual machines.')).toBeVisible()
  expect(screen.getAllByRole('button', { name: 'Run workflow' }).at(-1)).toBeDisabled()
})

it('offers to assign a machine without an owner, and reads no runs', () => {
  renderTab({ machine: { ...machine, ownerUserId: null }, mine: false })
  expect(screen.getByText('This machine has no owner')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /./ }))
  expect(onAdopt).toHaveBeenCalledOnce()
  expect(getBff).not.toHaveBeenCalled()
})

it('says why an administrator cannot run workflows on the machine of another account', () => {
  renderTab({ mine: false })
  expect(screen.getByText('This machine belongs to another account')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Run workflow' })).toBeNull()
  expect(getBff).not.toHaveBeenCalled()
})
