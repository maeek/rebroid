import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultConditionStep, defaultStep } from '../../editor/builder-utils'
import { WORKFLOW_START_KEY } from '../shared/automation-step-selection'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { WorkflowStepsEditor } from './workflow-steps-editor'
import type { AutomationStepForm } from '../../editor/step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'

const commands: AutomationCommand[] = [
  { uses: 'debug.log', label: 'Log message', description: 'Write a message to the execution history.' }
].map(command => ({
  ...command,
  requiredPermissions: [],
  administratorOnly: false,
  needs: ['android'],
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
}))

const first = { ...defaultStep('debug.log', 1, 'first'), id: 'first' }
const second = { ...defaultStep('debug.log', 2, 'second'), id: 'second' }

const renderList = (selectedStepKey: string | null, steps: AutomationStepForm[] = [first, second]) => {
  const onChange = vi.fn<(steps: AutomationStepForm[]) => void>()
  const onSelectStep = vi.fn<(key: string | null) => void>()
  render(
    <WorkflowStepsEditor
      steps={steps}
      commands={commands}
      selectedStepKey={selectedStepKey}
      yamlStepKey={null}
      onSelectStep={onSelectStep}
      onYamlStepKeyChange={() => undefined}
      onChange={onChange}
      onStepChange={() => undefined}
    />
  )
  return { onChange, onSelectStep }
}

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
})

afterEach(() => vi.unstubAllGlobals())

describe('workflow canvas editor', () => {
  it('names the steps that do not work on the type of the workflow', () => {
    render(
      <WorkflowStepsEditor
        steps={[first]}
        unsupported={{ type: 'virtual-machine', steps: [{ uses: 'android.launchPackage' }, { uses: 'android.tap' }] }}
        commands={commands}
        selectedStepKey={null}
        yamlStepKey={null}
        onSelectStep={() => undefined}
        onYamlStepKeyChange={() => undefined}
        onChange={() => undefined}
        onStepChange={() => undefined}
      />
    )
    expect(screen.getByText('These steps do not work on virtual machines')).toBeVisible()
    expect(screen.getByText('Launch app, Tap by pixels')).toBeVisible()
  })

  it('names a state that the type does not have, and does not say that the step fails', () => {
    render(
      <WorkflowStepsEditor
        steps={[first]}
        unsupported={{ type: 'docker', steps: [{ uses: 'machine.waitForState', state: 'guest-agent' }] }}
        commands={commands}
        selectedStepKey={null}
        yamlStepKey={null}
        onSelectStep={() => undefined}
        onYamlStepKeyChange={() => undefined}
        onChange={() => undefined}
        onStepChange={() => undefined}
      />
    )
    expect(screen.getByText('The awaited state does not exist on Docker containers')).toBeVisible()
    expect(screen.getByText('Wait for machine state: Has a guest agent that answers')).toBeVisible()
    expect(screen.queryByText(/These steps do not work/)).toBeNull()
  })

  it('adds a library step right after the selected step', () => {
    const { onChange, onSelectStep } = renderList('first')
    fireEvent.click(screen.getByRole('button', { name: 'Add Write to run log' }))

    const next = onChange.mock.calls.at(-1)?.[0] ?? []
    expect(next.map(step => step.clientKey)).toEqual(['first', expect.any(String), 'second'])
    expect(next[1]).toMatchObject({ kind: 'action', uses: 'debug.log' })
    expect(onSelectStep).toHaveBeenLastCalledWith(next[1]?.clientKey)
  })

  it('adds a Go back step that returns to the step before it', () => {
    const { onChange } = renderList('second')
    fireEvent.click(screen.getByRole('button', { name: 'Add Go back' }))

    const next = onChange.mock.calls.at(-1)?.[0] ?? []
    expect(next.at(-1)).toMatchObject({ kind: 'ref', target: 'second' })
  })

  it('adds at the start of the workflow when the Start node is selected', () => {
    const { onChange } = renderList(WORKFLOW_START_KEY)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: 'run log' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Write to run log' }))

    expect(
      onChange.mock.calls
        .at(-1)?.[0]
        .slice(1)
        .map(step => step.clientKey)
    ).toEqual(['first', 'second'])
  })

  it('shows the machine on the Start node as the input it is', () => {
    render(
      <WorkflowMachineTypeContext.Provider value='virtual-machine'>
        <WorkflowStepsEditor
          steps={[]}
          commands={commands}
          selectedStepKey={null}
          yamlStepKey={null}
          onSelectStep={() => undefined}
          onYamlStepKeyChange={() => undefined}
          onChange={() => undefined}
          onStepChange={() => undefined}
        />
      </WorkflowMachineTypeContext.Provider>
    )
    const start = screen.getByRole('button', { name: 'Edit how the workflow starts and its inputs' })
    expect(start).toHaveTextContent('Virtual machine')
    expect(start).not.toHaveTextContent('No inputs')
  })

  it('opens the starts and inputs from the Start node', () => {
    const { onSelectStep } = renderList(null)
    fireEvent.click(screen.getByRole('button', { name: 'Edit how the workflow starts and its inputs' }))

    expect(onSelectStep).toHaveBeenLastCalledWith(WORKFLOW_START_KEY)
  })
})

describe('step actions in the inspector menu', () => {
  const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More step actions' }))
  const lastSteps = (onChange: ReturnType<typeof renderList>['onChange']) =>
    (onChange.mock.calls.at(-1)?.[0] ?? []).map(step => step.clientKey)

  it('moves the selected step within its list and stops at either end', async () => {
    const { onChange } = renderList('second')
    openMenu()
    expect(await screen.findByRole('menuitem', { name: 'Move step down' })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move step up' }))

    expect(lastSteps(onChange)).toEqual(['second', 'first'])
  })

  it('duplicates the selected step right after it and selects the copy', async () => {
    const { onChange, onSelectStep } = renderList('first')
    openMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Duplicate' }))

    const next = onChange.mock.calls.at(-1)?.[0] ?? []
    expect(next.map(step => step.clientKey)).toEqual(['first', expect.any(String), 'second'])
    expect(next[1]).toMatchObject({ kind: 'action', uses: 'debug.log' })
    expect(next[1]?.clientKey).not.toBe('first')
    expect(onSelectStep).toHaveBeenLastCalledWith(next[1]?.clientKey)
  })

  it('deletes the selected step', async () => {
    const { onChange } = renderList('first')
    openMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete step' }))

    expect(lastSteps(onChange)).toEqual(['second'])
  })

  it('offers the same actions for blocks, which cannot be replaced by an action', async () => {
    const condition = { ...defaultConditionStep(3, 'check'), id: 'check' }
    renderList('check', [first, condition])
    openMenu()

    expect(await screen.findByRole('menuitem', { name: 'Move step up' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Delete step' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Replace block' })).toBeNull()
  })
})
