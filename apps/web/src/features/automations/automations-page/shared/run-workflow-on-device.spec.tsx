import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { runOnVirtualMachineAction } from '@/server/orchestrator/automations/automation-run-actions'
import { actionOk } from '@/shared/actions/action-result'
import { RunWorkflowOnDevice } from './run-workflow-on-device'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-run-actions', () => ({ runOnVirtualMachineAction: vi.fn() }))
vi.mock('@/lib/navigation/back-layers', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/navigation/back-layers')>()),
  afterClosingBackEntry: (fn: () => void) => fn()
}))
const workflow = { id: 'my-workflow', name: 'Check inventory', machineInputs: [{ key: 'machine', type: 'android' }] }
const virtualMachineWorkflow = { ...workflow, machineInputs: [{ key: 'machine', type: 'virtual-machine' }] }

beforeEach(() => vi.resetAllMocks())

it.each([
  ['managed', '/machines/android/phone/workflows?launchWorkflow=my-workflow'],
  ['external', '/machines/external/phone/workflows?launchWorkflow=my-workflow']
])('opens the %s run form only after the operator chooses a target', async (kind, href) => {
  vi.mocked(getBff).mockResolvedValue({ workflows: [workflow], targets: [{ id: 'phone', name: 'Shop phone', kind }] })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RunWorkflowOnDevice workflow={workflow} />
    </QueryClientProvider>
  )
  expect(getBff).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Run…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Run workflow' }))
  expect(dialog.getByRole('button', { name: 'Review run' })).toBeDisabled()
  fireEvent.click(await dialog.findByRole('combobox', { name: /Machine/ }))
  fireEvent.click(await screen.findByRole('option', { name: /^Shop phone/ }))
  expect(push).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button', { name: 'Review run' }))
  expect(push).toHaveBeenCalledExactlyOnceWith(href)
})

it('runs on a virtual machine from the dialog with the inputs, and opens the run', async () => {
  vi.mocked(getBff).mockResolvedValue({
    workflows: [{ ...virtualMachineWorkflow, inputRevision: 3, inputs: [{ key: 'version', type: 'text' }] }],
    targets: [{ kind: 'virtual-machine', hostId: 'lab', id: 'uuid', name: 'Build server', icon: null }]
  })
  vi.mocked(runOnVirtualMachineAction).mockResolvedValue(actionOk({ id: 'run-1' } as never))
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RunWorkflowOnDevice workflow={workflow} />
    </QueryClientProvider>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Run…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Run workflow' }))
  fireEvent.click(await dialog.findByRole('combobox', { name: /Machine/ }))
  fireEvent.click(await screen.findByRole('option', { name: /^Build server/ }))
  fireEvent.change(dialog.getByRole('textbox', { name: /version/ }), { target: { value: '1.2' } })
  expect(dialog.queryByRole('switch')).toBeNull()
  fireEvent.click(dialog.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith('/automations/workflows/my-workflow/runs/run-1'))
  expect(runOnVirtualMachineAction).toHaveBeenCalledExactlyOnceWith('my-workflow', {
    target: { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' },
    inputs: { version: '1.2' },
    inputRevision: 3
  })
})

it('says Run from the start for a workflow for virtual machines', async () => {
  vi.mocked(getBff).mockResolvedValue({
    workflows: [virtualMachineWorkflow],
    targets: [{ kind: 'virtual-machine', hostId: 'lab', id: 'uuid', name: 'Build server', icon: null }]
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RunWorkflowOnDevice workflow={workflow} />
    </QueryClientProvider>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Run…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Run workflow' }))
  await dialog.findByRole('combobox', { name: /Machine/ })
  expect(dialog.getByRole('button', { name: 'Run' })).toBeDisabled()
})
