import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { saveAutomationAction } from '@/server/orchestrator/automations/automation-management-actions'
import { runAutomationFromEditorAction } from '@/server/orchestrator/automations/automation-run-actions'
import { actionOk } from '@/shared/actions/action-result'
import { storePendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AutomationStepEditor } from '../steps/editors/automation-step-editor'
import { AutomationEditorPage } from './automation-editor-page'
import { buildYaml, defaultStep, definitionToForm } from './builder-utils'
import { WorkflowInputSettings } from './workflow-input-settings'
import type { AutomationStepForm } from './step-form'
import type { AutomationEditorPageProps } from './types'
import type { Automation, AutomationCommand, AutomationValidation } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/automations/workflows/new',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn(), getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-run-actions', () => ({
  runAutomationFromEditorAction: vi.fn(),
  runOnMachineAction: vi.fn()
}))
vi.mock('@/server/orchestrator/automations/automation-management-actions', () => ({
  saveAutomationAction: vi.fn()
}))
vi.mock('../steps/canvas/workflow-steps-editor', () => ({
  WorkflowStepsEditor: ({
    onChange,
    steps,
    commands,
    onStepChange,
    selectedStepKey,
    startChips = []
  }: {
    onChange: (steps: AutomationStepForm[]) => void
    steps: AutomationStepForm[]
    commands: AutomationCommand[]
    onStepChange: (index: number, step: AutomationStepForm) => void
    selectedStepKey: string | null
    startChips?: { label: string }[]
  }) => (
    <>
      <p>{'Starts: ' + startChips.map(chip => chip.label).join(', ')}</p>
      <p>{'Selected: ' + (steps.find(step => step.clientKey === selectedStepKey)?.id ?? 'none')}</p>
      <WorkflowInputSettings steps={steps} />
      {steps[0]?.kind === 'action' && commands.length > 0 && (
        <AutomationStepEditor
          step={steps[0]}
          commands={commands}
          stepOptions={[]}
          onChange={step => onStepChange(0, step)}
        />
      )}
      <button
        type='button'
        onClick={() => onChange([{ ...defaultStep('debug.log'), withJson: '{' }])}
      >
        Set invalid step input
      </button>
    </>
  )
}))
vi.mock('./automation-yaml-editor-section', () => ({
  AutomationYamlEditorSection: ({
    yaml,
    onYamlChange,
    error
  }: {
    yaml: string
    onYamlChange: (text: string) => void
    error: string | null
  }) => (
    <>
      <textarea
        aria-label='Workflow YAML'
        value={yaml}
        onChange={event => onYamlChange(event.target.value)}
      />
      {error && <p role='alert'>{error}</p>}
    </>
  )
}))

const definition: AutomationDefinition = {
  apiVersion: 'rebroid.io/automation/v3',
  kind: 'Workflow',
  metadata: { name: 'Saved workflow' },
  spec: {
    inputs: [{ key: 'machine', type: 'android', required: true }],
    steps: [{ id: 'start', uses: 'debug.log', with: { message: 'Start' } }]
  }
}
const savedYaml = buildYaml(definitionToForm(definition))
const savedWorkflow = {
  id: 'workflow-1',
  name: definition.metadata.name,
  machineInputs: [{ key: 'machine', type: 'android' }],
  description: null,
  tags: [],
  ownerUserId: 'owner-1',
  lastRunAt: null,
  lastRunId: null,
  lastStatus: 'never_run',
  lastError: null,
  yaml: savedYaml,
  definition,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
} satisfies Automation

const renderEditor = (
  initialAutomation?: Automation,
  commands: AutomationCommand[] = [],
  machineTypes: WorkflowMachineType[] = ['android'],
  props: Partial<AutomationEditorPageProps> = {}
) =>
  render(
    <FeatureFlagsProvider manifest={null}>
      <AutomationEditorPage
        initialAutomation={initialAutomation}
        initialCommands={commands}
        machineTypes={machineTypes}
        canUseAi={false}
        canManageAi={false}
        {...props}
      />
    </FeatureFlagsProvider>,
    { wrapper: QueryClientWrapper }
  )

const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:workflow')

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createObjectURL
      static revokeObjectURL = vi.fn()
    }
  )
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
})

it('tests unsaved changes on a device without saving or leaving the editor', async () => {
  localStorage.setItem('rebroid.workflow.test-target', 'managed:device-1')
  const name = 'Revised inventory check'
  vi.mocked(getBff).mockResolvedValue({
    workflows: [savedWorkflow],
    targets: [{ kind: 'managed', id: 'device-1', name: 'Pixel test' }],
    missing: {}
  })
  vi.mocked(runAutomationFromEditorAction).mockResolvedValue(
    actionOk({
      id: 'run-1',
      automationId: savedWorkflow.id,
      automationTriggerId: null,
      ownerUserId: 'user-1',
      targetDeviceId: 'device-1',
      targetProfileMode: null,
      targetProfileName: null,
      trigger: 'manual',
      status: 'queued',
      startedAt: null,
      completedAt: null,
      stepResults: [],
      error: null,
      createdAt: '2026-12-14T10:00:00.000Z',
      updatedAt: '2026-12-14T10:00:00.000Z'
    } as never)
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FeatureFlagsProvider manifest={null}>
        <AutomationEditorPage
          initialAutomation={savedWorkflow}
          initialCommands={[]}
          machineTypes={['android']}
          canRun
          canUseAi={false}
          canManageAi={false}
        />
      </FeatureFlagsProvider>
    </QueryClientProvider>
  )
  fireEvent.click(screen.getByRole('button', { name: savedWorkflow.name }))
  const input = screen.getByRole('textbox', { name: 'Workflow name' })
  fireEvent.change(input, { target: { value: name } })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.click(screen.getByRole('button', { name: 'Test draft' }))
  const dialog = await screen.findByRole('dialog', { name: 'Test draft' })
  const run = within(dialog).getByRole('button', { name: 'Test draft' })
  // The device used for the last test is chosen again.
  await waitFor(() => expect(run).toBeEnabled())
  fireEvent.click(run)
  await waitFor(() => expect(runAutomationFromEditorAction).toHaveBeenCalledTimes(1))
  const [{ id, input: request, yaml }] = vi.mocked(runAutomationFromEditorAction).mock.calls[0]
  expect(id).toBe(savedWorkflow.id)
  expect(request).toMatchObject({ targetDeviceId: 'device-1', useCurrentProfile: true })
  expect(yaml).toContain(name)
  expect(saveAutomationAction).not.toHaveBeenCalled()
  expect(screen.getByRole('heading', { name })).toBeVisible()
})

it('says what is missing in place of saving, and leads to it', async () => {
  const command: AutomationCommand = {
    uses: 'rebroid.backup.delete',
    label: 'Delete a backup',
    description: '',
    requiredPermissions: [],
    administratorOnly: false,
    needs: [],
    inputSchema: { type: 'object', properties: { backup: { type: 'object' } }, required: ['backup'] },
    outputs: [],
    editor: { inputDefaults: {}, inputFieldOrder: ['backup'], yamlSnippetFields: ['backup'] }
  }
  const unfinished = {
    ...savedWorkflow,
    definition: {
      ...definition,
      spec: {
        ...definition.spec,
        steps: [...definition.spec.steps, { id: 'empty', uses: 'rebroid.backup.delete', with: {} }]
      }
    }
  }
  renderEditor(unfinished, [command])
  expect(screen.getByText('Selected: start')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(saveAutomationAction).not.toHaveBeenCalled()
  expect(await screen.findByText('Selected: empty')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '1 to fill in' }))
  expect(within(await screen.findByRole('dialog', { name: 'To fill in' })).getAllByRole('button')).toHaveLength(1)
})

const bothTypes: WorkflowMachineType[] = ['android', 'virtual-machine']

it('shows the type of the page when a handed-over draft is refused', async () => {
  const answer = Promise.withResolvers<AutomationValidation>()
  vi.mocked(sendBff).mockReturnValueOnce(answer.promise)
  storePendingAutomationDraft({ yaml: savedYaml, ownerUserId: 'owner-1', sourceRunId: 'run-1' })
  renderEditor(undefined, [], bothTypes, { newType: 'android', draftOwnerUserId: 'owner-1' })
  expect(screen.queryByText(/^Type: /)).toBeNull()
  await act(async () => {
    answer.resolve({ valid: false, errors: ['Not allowed'], definition: null, yaml: null })
    await answer.promise
  })
  expect(screen.getByRole('alert')).toHaveTextContent('Not allowed')
  expect(screen.getByText('Type: Android')).toBeVisible()
  window.sessionStorage.clear()
})

it('offers a message about a failure and a schedule for a job that runs by itself, unless schedules cannot do it', async () => {
  const { unmount } = renderEditor(undefined, [], [], { newType: null, starter: 'backup', canRun: true })
  const list = await screen.findByRole('dialog', { name: 'To fill in' })
  expect(within(list).getByRole('button', { name: /When should it run/ })).toBeVisible()
  fireEvent.click(within(list).getByRole('button', { name: /Tell me if it fails/ }))
  expect(await screen.findByText('Selected: none')).toBeVisible()
  unmount()

  renderEditor(undefined, [], [], {
    newType: null,
    starter: 'backup',
    starters: [{ id: 'backup', notScheduled: true }],
    canRun: true
  })
  const limited = await screen.findByRole('dialog', { name: 'To fill in' })
  expect(within(limited).queryByRole('button', { name: /When should it run/ })).toBeNull()
})
