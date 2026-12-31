import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { defaultStep } from '../../editor/builder-utils'
import { AutomationStepEditor } from '../../steps/editors/automation-step-editor'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import type { AutomationActionStepForm } from '../../editor/step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'

const outputs = [{ key: 'x', label: 'X', type: 'number' as const, description: '' }]

const showEditor = (uses: string, input?: Record<string, unknown>, properties?: Record<string, unknown>) => {
  let step = defaultStep(uses) as AutomationActionStepForm
  if (input) step = { ...step, withJson: JSON.stringify(input) }
  const command: AutomationCommand = {
    uses,
    label: uses,
    description: '',
    requiredPermissions: [],
    administratorOnly: false,
    needs: ['desktop-input'],
    inputSchema: { type: 'object', properties },
    outputs: [],
    editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
  }
  const Editor = () => {
    const [current, setCurrent] = useState(step)
    return (
      <AutomationStepEditor
        step={current}
        commands={properties ? [command] : []}
        stepOptions={[{ id: 'find', label: 'Find on screen', outputs }] as never}
        onChange={next => {
          step = next
          setCurrent(next)
        }}
      />
    )
  }
  render(<Editor />)
  return () => JSON.parse(step.withJson) as Record<string, unknown>
}

it('shows saved keys that are not in the list, and marks ones that no step can press', () => {
  showEditor('keyboard.press', { keys: 'Ctrl+Nope' })
  const field = screen.getByRole('textbox', { name: 'Key names' })
  expect(field).toHaveValue('Ctrl+Nope')
  expect(field).toHaveAccessibleDescription(/such as Ctrl\+Alt\+Delete, Win or F5/)
})

it('keeps a section open when the linked value in it becomes a fixed one again', () => {
  const Section = ({ linked }: { linked: boolean }) => (
    <AdvancedActionFields
      label='Repeat'
      open={linked}
    >
      <input aria-label='Presses' />
    </AdvancedActionFields>
  )
  const { rerender } = render(<Section linked={false} />)
  const section = screen.getByRole('group')
  expect(section).not.toHaveAttribute('open')
  rerender(<Section linked />)
  rerender(<Section linked={false} />)
  expect(section).toHaveAttribute('open')
})
