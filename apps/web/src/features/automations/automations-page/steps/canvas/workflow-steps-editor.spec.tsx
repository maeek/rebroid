import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultStep, type AutomationStepForm } from '../../editor/builder-utils'
import { WORKFLOW_START_KEY } from '../shared/automation-step-selection'
import { WorkflowStepsEditor } from './workflow-steps-editor'
import type { AutomationCommand } from '@/shared/contracts/automation'

const commands: AutomationCommand[] = [
  { uses: 'debug.log', label: 'Log message', description: 'Write a message to the execution history.' }
].map(command => ({
  ...command,
  requiredPermissions: [],
  administratorOnly: false,
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
}))

const first = { ...defaultStep('debug.log', 1, 'first'), id: 'first' }
const second = { ...defaultStep('debug.log', 2, 'second'), id: 'second' }

const renderList = (selectedStepKey: string | null) => {
  const onChange = vi.fn<(steps: AutomationStepForm[]) => void>()
  const onSelectStep = vi.fn<(key: string | null) => void>()
  render(
    <WorkflowStepsEditor
      steps={[first, second]}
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
    fireEvent.click(screen.getByRole('button', { name: 'Add Write to run log' }))

    expect(
      onChange.mock.calls
        .at(-1)?.[0]
        .slice(1)
        .map(step => step.clientKey)
    ).toEqual(['first', 'second'])
  })

  it('opens the starts and inputs from the Start node', () => {
    const { onSelectStep } = renderList(null)
    fireEvent.click(screen.getByRole('button', { name: 'Edit how the workflow starts and its inputs' }))

    expect(onSelectStep).toHaveBeenLastCalledWith(WORKFLOW_START_KEY)
  })
})
