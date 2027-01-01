import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultConditionStep, defaultStep } from '../../editor/builder-utils'
import { WORKFLOW_START_KEY } from '../shared/automation-step-selection'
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

describe('workflow canvas editor', () => {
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

  it('adds the first step into the selected block', () => {
    const condition = { ...defaultConditionStep(3, 'check'), id: 'check', thenSteps: [] }
    const { onChange } = renderList('check', [first, condition])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: 'run log' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Write to run log' }))

    expect(onChange.mock.calls.at(-1)?.[0]).toMatchObject([{ id: 'first' }, { thenSteps: [{ uses: 'debug.log' }] }])
  })
})

describe('step actions in the inspector menu', () => {
  const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More step actions' }))

  it('offers the same actions for blocks, which cannot be replaced by an action', async () => {
    const condition = { ...defaultConditionStep(3, 'check'), id: 'check' }
    renderList('check', [first, condition])
    openMenu()

    expect(await screen.findByRole('menuitem', { name: 'Move step up' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Delete step' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Replace block' })).toBeNull()
  })
})
