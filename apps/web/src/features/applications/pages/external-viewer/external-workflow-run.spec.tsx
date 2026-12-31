import type { ReactElement } from 'react'
import { fireEvent, render as renderTree, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { runAutomationAction } from '@/server/orchestrator/automations/automation-run-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { ExternalWorkflowRun } from './external-workflow-run'
import type { RunnableAutomationOption } from '@/shared/contracts/automation'

// The editor loads lazily; preload it so the first open does not race a cold import.
beforeAll(async () => {
  await import('@/features/shortcuts/shortcut-editor')
})

const render = (ui: ReactElement) => renderTree(ui, { wrapper: QueryClientWrapper })

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-run-actions', () => ({ runAutomationAction: vi.fn() }))
vi.mock('@/shared/ui/automation/use-workflow-run-updates', () => ({ useWorkflowRunUpdates: () => ({ active: false }) }))

/** Every text of the toasts so far. */
const said = () =>
  vi
    .mocked(toast)
    .mock.calls.map(([{ title, description, detail }]) => [title, description, detail].filter(Boolean).join(' '))
    .join('\n')

it('opens shortcut review on the selected external device with reusable text and a prompt for one-run secrets', async () => {
  const option: RunnableAutomationOption = {
    id: 'workflow',
    name: 'Inventory',
    machineInputs: [{ key: 'machine', type: 'android' }],
    inputRevision: 1,
    inputs: [
      { key: 'city', type: 'text' },
      { key: 'pin', type: 'secret' }
    ]
  }
  vi.mocked(getBff).mockResolvedValue({
    workflows: [option],
    targets: [{ kind: 'external', id: 'phone', name: 'Lab phone' }],
    missing: {}
  })
  render(
    <ExternalWorkflowRun
      deviceId='phone'
      attachmentId='attachment'
      initialWorkflowId='workflow'
      workflows={[option]}
    />
  )
  fireEvent.change(screen.getByLabelText('city'), { target: { value: 'Denver' } })
  fireEvent.change(screen.getByLabelText('pin'), { target: { value: 'one launch only' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save as shortcut' }))
  const editor = within(await screen.findByRole('dialog', { name: 'New shortcut' }))
  expect(await editor.findByLabelText('city')).toHaveValue('Denver')
  expect(editor.getByRole('combobox', { name: /^Machine/ })).toHaveValue('Lab phone')
  expect(editor.getByRole('switch', { name: 'Review inputs before each run' })).toBeChecked()
  expect(editor.queryByDisplayValue('one launch only')).not.toBeInTheDocument()
  expect(runAutomationAction).not.toHaveBeenCalled()
})

it('discards entered values on a revision change and submits new values with the displayed revision', async () => {
  const option: RunnableAutomationOption = {
    id: 'workflow',
    name: 'Inventory',
    machineInputs: [{ key: 'machine', type: 'android' }],
    inputRevision: 4,
    inputs: [{ key: 'pin', type: 'secret' }]
  }
  const viewer = (workflow: RunnableAutomationOption) => (
    <ExternalWorkflowRun
      deviceId='phone'
      attachmentId='attachment'
      initialWorkflowId={workflow.id}
      workflows={[workflow]}
      canViewFullTrace
    />
  )
  const { rerender } = render(viewer(option))
  expect(screen.getByRole('combobox', { name: 'Workflow' })).toHaveValue('Inventory')
  expect(runAutomationAction).not.toHaveBeenCalled()
  const field = screen.getByLabelText('pin')
  expect(field).toHaveAttribute('type', 'password')
  fireEvent.change(field, { target: { value: 'private fixture' } })
  rerender(viewer({ ...option, inputRevision: 5, inputs: [{ key: 'pin', type: 'text' }] }))
  expect(screen.getByLabelText('pin')).toHaveValue('')
  expect(screen.getByLabelText('pin')).toHaveAttribute('type', 'text')
  fireEvent.change(screen.getByLabelText('pin'), { target: { value: 'public fixture' } })
  vi.mocked(runAutomationAction).mockResolvedValue(actionOk({ staleInputs: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Run workflow' }))
  await waitFor(() =>
    expect(runAutomationAction).toHaveBeenCalledExactlyOnceWith({
      id: 'workflow',
      input: {
        targetDeviceId: 'phone',
        attachmentId: 'attachment',
        inputRevision: 5,
        inputs: { pin: 'public fixture' }
      }
    })
  )
  await waitFor(() => expect(said()).toMatch(/Workflow inputs changed/))
})

it('says in the active language that the inputs changed', async () => {
  vi.mocked(runAutomationAction).mockResolvedValue(actionOk({ staleInputs: true }))
  renderWithLocale(
    <ExternalWorkflowRun
      deviceId='phone'
      attachmentId='attachment'
      initialWorkflowId='workflow'
      workflows={[
        { id: 'workflow', name: 'Inventory', machineInputs: [{ key: 'machine', type: 'android' }], inputRevision: 4 }
      ]}
    />,
    'pl',
    { wrapper: QueryClientWrapper }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Uruchom przepływ pracy' }))
  await waitFor(() => expect(said()).toMatch(/Dane wejściowe przepływu pracy uległy zmianie/))
})

it('shows why the server refused the run, with its kind in the active language', async () => {
  vi.mocked(runAutomationAction).mockResolvedValue(
    actionError({ message: 'The verified attachment changed. Open the device viewer again.', code: 'conflict' })
  )
  renderWithLocale(
    <ExternalWorkflowRun
      deviceId='phone'
      attachmentId='attachment'
      initialWorkflowId='workflow'
      workflows={[
        {
          id: 'workflow',
          name: 'Inventory',
          machineInputs: [{ key: 'machine', type: 'android' }],
          inputRevision: 1,
          inputs: []
        }
      ]}
    />,
    'pl',
    { wrapper: QueryClientWrapper }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Uruchom przepływ pracy' }))
  await waitFor(() =>
    expect(said()).toMatch(/Element zmienił się lub jest w użyciu\..*The verified attachment changed/)
  )
})
