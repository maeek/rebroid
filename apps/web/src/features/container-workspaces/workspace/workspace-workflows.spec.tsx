import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { runOnMachineAction } from '@/server/orchestrator/automations/automation-run-actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { WorkspaceWorkflows } from './workspace-workflows'
import type { AutomationRun } from '@/shared/contracts/automation'

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/machines/containers/w1/workflows',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-run-actions', () => ({ runOnMachineAction: vi.fn() }))

const show = (mine: boolean) =>
  render(
    <WorkspaceWorkflows
      workspaceId='w1'
      access={{ mine, canViewFullTrace: true, canTrySteps: false }}
    />,
    { wrapper: QueryClientWrapper }
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockImplementation(async (url: string) =>
    url.includes('runnable-options')
      ? [{ id: 'sign-in', name: 'Sign in', machineInputs: [] }]
      : { items: [], total: 0, pageSize: 25 }
  )
})

it('reads the runs of this container and starts a workflow for apps and desktops on it', async () => {
  vi.mocked(runOnMachineAction).mockResolvedValue(actionOk({ id: 'run-1', status: 'queued' } as AutomationRun))
  show(true)
  await waitFor(() =>
    expect(vi.mocked(getBff).mock.calls[0]?.[0]).toContain('/api/bff/container-workspaces/w1/workflow-runs')
  )
  fireEvent.click(screen.getByRole('button', { name: 'Run workflow' }))
  await screen.findByDisplayValue('Sign in')
  expect(screen.getByText('Runs one of your workflows for apps and desktops on this machine.')).toBeVisible()
  expect(getBff).toHaveBeenCalledWith(
    '/api/bff/automations/runnable-options?type=container-workspace',
    expect.anything()
  )
  fireEvent.click(screen.getAllByRole('button', { name: 'Run workflow' }).at(-1)!)
  await waitFor(() =>
    expect(runOnMachineAction).toHaveBeenCalledWith({
      id: 'sign-in',
      input: { target: { kind: 'container-workspace', id: 'w1' } }
    })
  )
})

it('says why an administrator cannot run workflows on the container of another account', () => {
  show(false)
  expect(screen.getByText('This machine belongs to another account')).toBeVisible()
  expect(getBff).not.toHaveBeenCalled()
})
