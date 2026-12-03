import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { runAutomationAction } from '@/server/orchestrator/automations/automation-run-actions'
import { ExternalWorkflowRun } from './external-workflow-run'
import type { RunnableAutomationOption } from '@/shared/contracts/automation'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/server/orchestrator/automations/automation-run-actions', () => ({ runAutomationAction: vi.fn() }))
vi.mock('@/shared/ui/automation/use-workflow-run-updates', () => ({ useWorkflowRunUpdates: () => ({ active: false }) }))

it('discards entered values on a revision change and submits new values with the displayed revision', async () => {
  const option: RunnableAutomationOption = {
    id: 'workflow',
    name: 'Inventory',
    inputRevision: 4,
    inputs: [{ key: 'pin', type: 'secret' }]
  }
  const viewer = (workflow: RunnableAutomationOption) => (
    <ExternalWorkflowRun
      deviceId='phone'
      attachmentId='attachment'
      workflows={[workflow]}
    />
  )
  const { rerender } = render(viewer(option))
  fireEvent.click(screen.getByRole('combobox', { name: 'Workflow' }))
  fireEvent.click(await screen.findByRole('option', { name: 'Inventory' }))
  const field = screen.getByLabelText('pin')
  expect(field).toHaveAttribute('type', 'password')
  fireEvent.change(field, { target: { value: 'private fixture' } })
  rerender(viewer({ ...option, inputRevision: 5, inputs: [{ key: 'pin', type: 'text' }] }))
  expect(screen.getByLabelText('pin')).toHaveValue('')
  expect(screen.getByLabelText('pin')).toHaveAttribute('type', 'text')
  fireEvent.change(screen.getByLabelText('pin'), { target: { value: 'public fixture' } })
  vi.mocked(runAutomationAction).mockResolvedValue({ staleInputs: true })
  fireEvent.click(screen.getByRole('button', { name: 'Run workflow' }))
  await waitFor(() =>
    expect(runAutomationAction).toHaveBeenCalledExactlyOnceWith('workflow', {
      targetDeviceId: 'phone',
      attachmentId: 'attachment',
      inputRevision: 5,
      inputs: { pin: 'public fixture' }
    })
  )
  expect(await screen.findByText(/Workflow inputs changed/)).toBeVisible()
})
