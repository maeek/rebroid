import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { saveAutomationAction } from '@/server/orchestrator/automations/automation-management-actions'
import { runAutomationFromEditorAction } from '@/server/orchestrator/automations/automation-run-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { storePendingAutomationDraft } from '@/shared/model/automation-draft/pending-automation-draft'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AutomationStepEditor } from '../steps/editors/automation-step-editor'
import { AutomationEditorPage } from './automation-editor-page'
import { buildYaml, defaultStep, definitionToForm } from './builder-utils'
import { WorkflowInputSettings } from './workflow-input-settings'
import type { AutomationStepForm } from './step-form'
import type { AutomationEditorPageProps, WorkflowStarts } from './types'
import type { Automation, AutomationCommand, AutomationValidation } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities'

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
    startChips = []
  }: {
    onChange: (steps: AutomationStepForm[]) => void
    steps: AutomationStepForm[]
    commands: AutomationCommand[]
    onStepChange: (index: number, step: AutomationStepForm) => void
    startChips?: { label: string }[]
  }) => (
    <>
      <p>{'Starts: ' + startChips.map(chip => chip.label).join(', ')}</p>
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

const saveButton = () => screen.getByRole('button', { name: 'Save' })
const exportItem = () => screen.getByRole('menuitem', { name: 'Export workflow' })
const openActions = () => fireEvent.click(screen.getByRole('button', { name: 'More workflow actions' }))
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

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

it.each([
  { label: 'new', workflow: undefined },
  { label: 'saved', workflow: savedWorkflow }
])('blocks Save, Export, and opening YAML for an invalid $label visual draft', ({ workflow }) => {
  renderEditor(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Set invalid step input' }))

  expect(screen.getByText(/Fix invalid step inputs before saving/)).toBeVisible()
  expect(saveButton()).toBeDisabled()
  fireEvent.click(saveButton())
  fireEvent.click(screen.getByRole('radio', { name: 'YAML' }))
  expect(screen.queryByRole('textbox', { name: 'Workflow YAML' })).toBeNull()

  // Wide screens show Export in the toolbar; a new workflow has no menu there, only the Details button.
  const exportButton = screen.getByRole('button', { name: 'Export workflow' })
  expect(exportButton).toBeDisabled()
  fireEvent.click(exportButton)
  expect(saveAutomationAction).not.toHaveBeenCalled()
  expect(createObjectURL).not.toHaveBeenCalled()
})

it('blocks Visual Save and Export until the input referenced by a step is declared', async () => {
  const withBinding: AutomationDefinition = {
    ...definition,
    spec: {
      inputs: [{ key: 'machine', type: 'android', required: true }],
      steps: [{ id: 'log-copy', uses: 'debug.log', with: { message: { $input: 'release' } } }]
    }
  }
  renderEditor({ ...savedWorkflow, definition: withBinding, yaml: buildYaml(definitionToForm(withBinding)) }, [
    {
      uses: 'debug.log',
      label: 'Log',
      description: '',
      requiredPermissions: [],
      administratorOnly: false,
      needs: ['android'],
      inputSchema: { properties: { message: { type: 'string' } } },
      outputs: [],
      editor: { inputDefaults: {}, inputFieldOrder: ['message'], yamlSnippetFields: [] }
    }
  ])
  expect(saveButton()).toBeDisabled()
  openActions()
  expect(exportItem()).toHaveAttribute('aria-disabled', 'true')
  fireEvent.keyDown(exportItem(), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

  fireEvent.click(screen.getByRole('button', { name: 'Add input' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Add workflow input' }))
  fireEvent.change(dialog.getByRole('textbox', { name: 'Input key' }), { target: { value: 'release' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Add input' }))
  await waitFor(() => expect(saveButton()).toBeEnabled())
  openActions()
  expect(exportItem()).not.toHaveAttribute('aria-disabled', 'true')
})

it('ignores older YAML validation and exports the current text after its own check', async () => {
  vi.useFakeTimers()
  const first = Promise.withResolvers<AutomationValidation>()
  const next = Promise.withResolvers<AutomationValidation>()
  vi.mocked(sendBff).mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise)
  const editedYaml = `${savedYaml.replace('Saved workflow', 'Edited workflow')}\n\n`
  const editedDefinition = { ...definition, metadata: { name: 'Edited workflow' } }
  renderEditor(savedWorkflow)

  fireEvent.click(screen.getByRole('radio', { name: 'YAML' }))
  await act(async () => vi.advanceTimersByTimeAsync(450))
  fireEvent.change(screen.getByRole('textbox', { name: 'Workflow YAML' }), { target: { value: editedYaml } })
  await act(async () => vi.advanceTimersByTimeAsync(450))
  await act(async () => {
    first.resolve({ valid: true, errors: [], definition, yaml: savedYaml })
    await first.promise
  })

  expect(saveButton()).toBeEnabled()
  expect(screen.getByRole('textbox', { name: 'Workflow YAML' })).toHaveValue(editedYaml)
  openActions()
  expect(exportItem()).toHaveAttribute('aria-disabled', 'true')

  await act(async () => {
    next.resolve({ valid: true, errors: [], definition: editedDefinition, yaml: editedYaml.trim() })
    await next.promise
  })
  expect(exportItem()).not.toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(exportItem())
  expect(createObjectURL).toHaveBeenCalledTimes(1)
  const blob = createObjectURL.mock.calls[0][0]
  vi.useRealTimers()
  const text = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Expected YAML text'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Could not read exported YAML'))
    reader.readAsText(blob)
  })
  expect(text).toBe(editedYaml)
})

it('saves the exact YAML on the first click without waiting for the background check', async () => {
  const editedYaml = savedYaml.replace('Saved workflow', 'Edited workflow')
  const editedDefinition = { ...definition, metadata: { name: 'Edited workflow' } }
  const saved = { ...savedWorkflow, name: 'Edited workflow', yaml: editedYaml, definition: editedDefinition }
  const request = Promise.withResolvers<Awaited<ReturnType<typeof saveAutomationAction>>>()
  vi.mocked(saveAutomationAction).mockReturnValueOnce(request.promise)
  renderEditor(savedWorkflow)

  fireEvent.click(screen.getByRole('radio', { name: 'YAML' }))
  const editor = screen.getByRole('textbox', { name: 'Workflow YAML' })
  fireEvent.change(editor, { target: { value: editedYaml } })
  fireEvent.click(saveButton())
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  expect(saveAutomationAction).toHaveBeenCalledExactlyOnceWith({ id: savedWorkflow.id, yaml: editedYaml })
  expect(sendBff).not.toHaveBeenCalled()

  request.resolve(actionOk(saved))
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Edited workflow' })).toBeVisible())
  expect(editor).toHaveValue(editedYaml)
})

it('keeps rejected YAML and puts the validation error beside the editor', async () => {
  vi.mocked(saveAutomationAction).mockResolvedValueOnce(
    actionError({ message: 'Editor error', code: 'validation', fieldErrors: { yaml: ['Invalid workflow root'] } })
  )
  renderEditor(savedWorkflow)
  fireEvent.click(screen.getByRole('radio', { name: 'YAML' }))
  const editor = screen.getByRole('textbox', { name: 'Workflow YAML' })
  fireEvent.change(editor, { target: { value: '[' } })
  fireEvent.click(saveButton())

  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid workflow root')
  expect(editor).toHaveValue('[')
  expect(saveButton()).toBeEnabled()
})

it('omits a pending secret replacement when its declaration is removed in YAML', async () => {
  const withSecret: AutomationDefinition = {
    ...definition,
    spec: { ...definition.spec, inputs: [{ key: 'pin', type: 'secret' }] }
  }
  vi.mocked(sendBff).mockResolvedValue({ valid: true, errors: [], definition, yaml: savedYaml })
  vi.mocked(saveAutomationAction).mockResolvedValue(actionOk(savedWorkflow))
  renderEditor({
    ...savedWorkflow,
    definition: withSecret,
    yaml: buildYaml(definitionToForm(withSecret)),
    configuredSecrets: ['pin']
  })
  fireEvent.click(screen.getByRole('button', { name: 'Edit input pin' }))
  fireEvent.click(screen.getByRole('button', { name: 'Replace secret' }))
  fireEvent.change(screen.getByLabelText('Replacement secret for pin'), { target: { value: 'sample-replacement' } })
  fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }))
  fireEvent.click(screen.getByRole('radio', { name: 'YAML' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Workflow YAML' }), { target: { value: savedYaml } })
  fireEvent.click(saveButton())
  const confirmation = within(await screen.findByRole('dialog', { name: 'Remove saved secrets?' }))
  expect(saveAutomationAction).not.toHaveBeenCalled()
  fireEvent.click(confirmation.getByRole('button', { name: 'Remove and save' }))
  await waitFor(() =>
    expect(saveAutomationAction).toHaveBeenCalledExactlyOnceWith({ id: savedWorkflow.id, yaml: savedYaml })
  )
})

it('requires confirmation before saving the removal of a configured secret input from Visual', async () => {
  const withSecret: AutomationDefinition = {
    ...definition,
    spec: { ...definition.spec, inputs: [...(definition.spec.inputs ?? []), { key: 'pin', type: 'secret' }] }
  }
  vi.mocked(saveAutomationAction).mockResolvedValue(actionOk(savedWorkflow))
  renderEditor({
    ...savedWorkflow,
    definition: withSecret,
    yaml: buildYaml(definitionToForm(withSecret)),
    configuredSecrets: ['pin']
  })
  fireEvent.click(screen.getByRole('button', { name: 'Edit input pin' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remove input' }))
  fireEvent.click(saveButton())
  const confirmationDialog = { name: 'Remove saved secrets?' }
  const confirmation = within(await screen.findByRole('dialog', confirmationDialog))
  expect(confirmation.getByText(/permanently delete.*pin/)).toBeVisible()
  fireEvent.click(confirmation.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(saveButton()).toBeEnabled())
  expect(saveAutomationAction).not.toHaveBeenCalled()
  fireEvent.click(saveButton())
  fireEvent.click(
    within(await screen.findByRole('dialog', confirmationDialog)).getByRole('button', { name: 'Remove and save' })
  )
  await waitFor(() =>
    expect(saveAutomationAction).toHaveBeenCalledExactlyOnceWith({ id: savedWorkflow.id, yaml: savedYaml })
  )
})

it.each(['replacement', 'removal'])('omits an undone secret %s from the actual workflow save', async operation => {
  const withSecret: AutomationDefinition = {
    ...definition,
    spec: { ...definition.spec, inputs: [{ key: 'pin', type: 'secret' }] }
  }
  const workflow = {
    ...savedWorkflow,
    yaml: buildYaml(definitionToForm(withSecret)),
    definition: withSecret,
    inputRevision: 4,
    configuredSecrets: ['pin']
  }
  vi.mocked(saveAutomationAction).mockResolvedValue(actionOk(workflow))
  renderEditor(workflow)
  fireEvent.click(screen.getByRole('button', { name: 'Edit input pin' }))
  fireEvent.click(screen.getByRole('switch', { name: 'Required at run time' }))
  if (operation === 'replacement') {
    fireEvent.click(screen.getByRole('button', { name: 'Replace secret' }))
    fireEvent.change(screen.getByLabelText('Replacement secret for pin'), { target: { value: 'sample-replacement' } })
  } else {
    fireEvent.click(screen.getByRole('button', { name: 'Remove secret' }))
    const confirmation = within(screen.getByRole('dialog', { name: 'Remove saved secret?' }))
    fireEvent.click(confirmation.getByRole('button', { name: 'Remove secret' }))
  }
  fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }))
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  fireEvent.click(saveButton())
  await waitFor(() =>
    expect(saveAutomationAction).toHaveBeenCalledExactlyOnceWith({
      id: workflow.id,
      inputRevision: 4,
      yaml: workflow.yaml
    })
  )
})

it.each([false, true])(
  'saves an inline secret declaration and its field binding together after Undo (redo=%s)',
  async redo => {
    const assertion: AutomationDefinition = {
      ...definition,
      spec: {
        inputs: [{ key: 'machine', type: 'android', required: true }],
        steps: [{ id: 'check', uses: 'android.assertTextExists', with: { text: 'Ready' } }]
      }
    }
    const workflow = { ...savedWorkflow, definition: assertion, yaml: buildYaml(definitionToForm(assertion)) }
    vi.mocked(saveAutomationAction).mockResolvedValue(actionOk(workflow))
    renderEditor(workflow, [
      {
        uses: 'android.assertTextExists',
        label: 'Check text',
        description: '',
        requiredPermissions: [],
        administratorOnly: false,
        needs: ['android'],
        inputSchema: { properties: { text: { type: 'string' } } },
        outputs: [],
        editor: { inputDefaults: {}, inputFieldOrder: ['text'], yamlSnippetFields: [] }
      }
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Use input or output for Text' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add workflow input' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Add workflow input' }))
    fireEvent.change(dialog.getByRole('textbox', { name: 'Input key' }), { target: { value: 'pin' } })
    fireEvent.click(dialog.getByRole('combobox', { name: 'Input type' }))
    const secret = await screen.findByRole('option', { name: 'Secret' })
    fireEvent.pointerDown(secret, { pointerType: 'mouse' })
    fireEvent.click(secret)
    fireEvent.click(dialog.getByRole('button', { name: 'Set secret' }))
    fireEvent.change(dialog.getByLabelText('Replacement secret for pin'), { target: { value: 'sample-pin' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Add input' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.queryByRole('button', { name: 'Edit input pin' })).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Text' })).toHaveValue('Ready')
    if (redo) {
      fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
      expect(screen.getByRole('button', { name: 'Edit input pin' })).toBeVisible()
      expect(screen.getByRole('status', { name: 'Text' })).toHaveTextContent('pin')
    }
    fireEvent.click(saveButton())
    await waitFor(() => expect(saveAutomationAction).toHaveBeenCalledTimes(1))
    const payload = vi.mocked(saveAutomationAction).mock.calls[0][0]
    if (redo) {
      expect(payload).toHaveProperty('secretChanges', { pin: 'sample-pin' })
      expect(payload.yaml).toContain('$input: pin')
      expect(payload.yaml).not.toContain('sample-pin')
    } else {
      expect(payload).toEqual({ id: workflow.id, yaml: workflow.yaml })
    }
  }
)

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

const command = (uses: string, needs: TargetCapability[]): AutomationCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs,
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
})
const machineCommands = [
  command('android.viewerCommand', ['android']),
  command('debug.log', []),
  command('machine.start', ['start'])
]
const bothTypes: WorkflowMachineType[] = ['android', 'virtual-machine']

it.each([
  { type: 'android', uses: 'android.viewerCommand', shown: 'Type: Android' },
  { type: 'virtual-machine', uses: 'machine.start', shown: 'Type: Virtual machine' }
] as const)('starts a new workflow for $type with a step that works there', async ({ type, uses, shown }) => {
  vi.mocked(saveAutomationAction).mockResolvedValue(actionError({ code: 'validation', message: 'Stop here' }))
  renderEditor(undefined, machineCommands, bothTypes, { newType: type })
  expect(screen.getByText(shown)).toBeVisible()
  fireEvent.click(saveButton())
  await waitFor(() => expect(saveAutomationAction).toHaveBeenCalled())
  const { yaml } = vi.mocked(saveAutomationAction).mock.calls[0][0]
  expect(yaml).toContain(`uses: ${uses}`)
  expect(yaml).toContain(`type: ${type}`)
})

describe('changing the type', () => {
  const openDialog = async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Machine: / }))
    return within(await screen.findByRole('dialog', { name: 'Change type' }))
  }
  const phone = { kind: 'device', id: 'phone' }
  const server = { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' }
  const starts = actionOk({
    schedules: [{ name: 'Daily', enabled: true, target: phone }],
    endpoints: [
      {
        name: 'Till',
        listeners: [
          { id: 'one', target: phone },
          { id: 'two', target: phone },
          { id: 'three', target: phone }
        ]
      },
      { name: 'Unused', listeners: [] }
    ],
    latest: null
  } as unknown as WorkflowStarts)

  it('says how many schedules and listeners stop, and undo takes the change back', async () => {
    renderEditor(savedWorkflow, machineCommands, bothTypes, { starts })
    const dialog = await openDialog()
    expect(dialog.getByRole('radio', { name: 'Virtual machine' })).toBeChecked()
    expect(dialog.getByText('1 schedule does not run until it has a virtual machine.')).toBeVisible()
    expect(dialog.getByText('3 webhook listeners do not run until they have a virtual machine.')).toBeVisible()
    fireEvent.click(dialog.getByRole('button', { name: 'Change type' }))
    expect(screen.getByText('Type: Virtual machine')).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(saveButton()).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByText('Type: Android')).toBeVisible()
  })

  it('shows on the canvas only the webhooks that start this workflow', () => {
    renderEditor(savedWorkflow, machineCommands, bothTypes, { starts })
    expect(screen.getByText('Starts: Daily, Till')).toBeVisible()
  })

  it('counts only the schedules and listeners on virtual machines on the way back to Android', async () => {
    const machine = { key: 'machine', type: 'virtual-machine', required: true } as const
    const onMachines = { ...definition, spec: { ...definition.spec, inputs: [machine] } }
    const { unmount } = renderEditor({ ...savedWorkflow, definition: onMachines }, machineCommands, bothTypes, {
      starts
    })
    let dialog = await openDialog()
    expect(dialog.getByRole('radio', { name: 'Android' })).toBeChecked()
    expect(dialog.getByRole('button', { name: 'Change type' })).toBeEnabled()
    expect(dialog.queryByText(/run until|stop running/)).toBeNull()
    unmount()
    const onLab = actionOk({
      schedules: [{ target: server }, { target: server }],
      endpoints: [
        {
          name: 'Till',
          listeners: [
            { id: 'one', target: server },
            { id: 'two', target: phone }
          ]
        }
      ],
      latest: null
    } as unknown as WorkflowStarts)
    renderEditor({ ...savedWorkflow, definition: onMachines }, machineCommands, bothTypes, { starts: onLab })
    dialog = await openDialog()
    expect(dialog.getByText('2 schedules do not run until they have a device.')).toBeVisible()
    expect(dialog.getByText('1 webhook listener does not run until it has a device.')).toBeVisible()
  })

  it('refuses a type that a step does not work on, and names the step', async () => {
    renderEditor(undefined, machineCommands, bothTypes, { newType: 'android', starts })
    const dialog = await openDialog()
    expect(dialog.getByText('These steps do not work on virtual machines')).toBeVisible()
    expect(dialog.getByText('Device control')).toBeVisible()
    expect(dialog.queryByText(/run until|stop running/)).toBeNull()
    expect(dialog.getByRole('button', { name: 'Change type' })).toBeDisabled()
    fireEvent.click(dialog.getByRole('radio', { name: 'Android' }))
    expect(dialog.queryByText('These steps do not work on virtual machines')).toBeNull()
    expect(dialog.getByRole('button', { name: 'Change type' })).toBeDisabled()
  })

  it('says that schedules and listeners stop when it could not count them', async () => {
    renderEditor(savedWorkflow, machineCommands, bothTypes, {
      starts: { ...actionError({ code: 'internal', message: 'Offline' }), requestId: 'request' }
    })
    const dialog = await openDialog()
    expect(
      dialog.getByText(
        'Schedules and webhook listeners on other machines do not run until they have a virtual machine.'
      )
    ).toBeVisible()
  })

  it('moves focus to the inputs when it leaves no other type to change to', async () => {
    renderEditor(savedWorkflow, machineCommands, ['virtual-machine'])
    const dialog = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Change type' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('button', { name: /^Machine: / })).toBeNull()
    expect(screen.getByRole('button', { name: 'Add input' })).toHaveFocus()
  })

  it('is not offered while there is no other type', () => {
    renderEditor(savedWorkflow, machineCommands)
    expect(screen.getByText('Machine: Android')).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Machine: / })).toBeNull()
  })
})

it('keeps showing the type while its YAML is checked or has an error', async () => {
  vi.useFakeTimers()
  const withStep = (uses: string, type: WorkflowMachineType): AutomationDefinition => ({
    ...definition,
    spec: { inputs: [{ key: 'machine', type, required: true }], steps: [{ id: 'first', uses, with: {} }] }
  })
  const tap = withStep('android.tap', 'android')
  const start = withStep('machine.start', 'virtual-machine')
  const startYaml = buildYaml(definitionToForm(start))
  renderEditor(
    {
      ...savedWorkflow,
      machineInputs: [{ key: 'machine', type: 'android' }],
      definition: tap,
      yaml: buildYaml(definitionToForm(tap))
    },
    [command('machine.start', ['start']), command('android.tap', ['android'])],
    ['android', 'virtual-machine']
  )
  const type = (value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: 'Workflow YAML' }), { target: { value } })
  const check = async (answer: Partial<AutomationValidation>) => {
    vi.mocked(sendBff).mockResolvedValueOnce({ errors: [], ...answer })
    await act(async () => vi.advanceTimersByTimeAsync(450))
  }

  fireEvent.click(screen.getByRole('radio', { name: 'YAML' }))
  expect(screen.getByText('Type: Android')).toBeVisible()
  type(startYaml)
  expect(screen.getByText('Type: Android')).toBeVisible()
  await check({ valid: true, definition: start })
  expect(screen.getByText('Type: Virtual machine')).toBeVisible()

  type(`${startYaml}\n`)
  expect(screen.getByText('Type: Virtual machine')).toBeVisible()
  await check({ valid: false, errors: ['Invalid workflow root'] })
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid workflow root')
  expect(screen.getByText('Type: Virtual machine')).toBeVisible()
})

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

it('does not save steps that do not work on the type', () => {
  const mixed: AutomationDefinition = {
    ...definition,
    spec: {
      inputs: [{ key: 'machine', type: 'android', required: true }],
      steps: [
        { id: 'start', uses: 'machine.start', with: {} },
        { id: 'tap', uses: 'android.tap', with: {} }
      ]
    }
  }
  const commands = [command('machine.start', ['start']), command('android.tap', ['android'])]
  renderEditor({ ...savedWorkflow, definition: mixed }, commands, ['android', 'virtual-machine'])
  expect(saveButton()).toBeDisabled()
  expect(screen.getByText('Type: Android')).toBeVisible()
})

it('undoes and redoes with the keyboard after a click on the canvas leaves focus on the page', () => {
  renderEditor(savedWorkflow)
  const undo = screen.getByRole('button', { name: 'Undo' })
  const redo = screen.getByRole('button', { name: 'Redo' })
  expect(undo).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Set invalid step input' }))
  expect(undo).toBeEnabled()

  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
  expect(undo).toBeDisabled()
  expect(redo).toBeEnabled()

  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true })
  expect(undo).toBeEnabled()
  expect(redo).toBeDisabled()
})
