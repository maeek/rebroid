import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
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

const choose = async (field: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: field }))
  const item = await screen.findByRole('option', { name: option })
  fireEvent.pointerDown(item, { pointerType: 'mouse' })
  fireEvent.click(item)
}
const change = (role: 'textbox' | 'spinbutton', name: string, value: string) =>
  fireEvent.change(screen.getByRole(role, { name }), { target: { value } })

it('clicks where the fields say, with another button and more than once', async () => {
  const saved = showEditor('mouse.click')
  expect(saved()).toEqual({ x: 0.5, y: 0.5, button: 'left', clicks: 1 })
  change('spinbutton', 'Across', '25')
  change('spinbutton', 'Down', '10')
  await choose('Button', 'Right button')
  await choose('Clicks', 'Double click')
  expect(saved()).toEqual({ x: 0.25, y: 0.1, button: 'right', clicks: 2 })
  fireEvent.click(screen.getByRole('button', { name: 'Center' }))
  expect(saved()).toEqual({ x: 0.5, y: 0.5, button: 'right', clicks: 2 })
})

it('marks a number of clicks that no step can make', () => {
  showEditor('mouse.click', { x: 0.5, y: 0.5, clicks: 5 })
  expect(screen.getByRole('combobox', { name: 'Clicks' })).toHaveAccessibleDescription(/at least 1 and at most 3/)
})

it('leaves the place of a click to the earlier step that finds it', () => {
  const input = { x: { $ref: { source: 'stepOutput', stepId: 'find', outputKey: 'x' } }, y: 0.5 }
  showEditor('mouse.click', input, { x: { type: 'number' }, y: { type: 'number' } })
  expect(screen.queryByRole('button', { name: 'Center' })).toBeNull()
  expect(screen.queryByRole('spinbutton', { name: 'Across' })).toBeNull()
  expect(screen.getByRole('spinbutton', { name: 'Down' })).toBeInTheDocument()
})

it('scrolls down in the middle of the screen, or as chosen', async () => {
  const saved = showEditor('mouse.scroll')
  expect(saved()).toEqual({ direction: 'down', notches: 3, x: 0.5, y: 0.5 })
  await choose('Direction', 'Up')
  change('spinbutton', 'Wheel notches', '10')
  expect(saved()).toEqual({ direction: 'up', notches: 10, x: 0.5, y: 0.5 })
  change('spinbutton', 'Wheel notches', '101')
  expect(screen.getByRole('spinbutton', { name: 'Wheel notches' })).toHaveAccessibleDescription(/at most 100/)
})

it('presses a common combination without any typing', async () => {
  const saved = showEditor('keyboard.press')
  expect(saved()).toEqual({ keys: 'Enter', times: 1 })
  expect(screen.queryByRole('textbox')).toBeNull()
  await choose('Keys', 'Ctrl+Alt+Delete')
  expect(saved()).toEqual({ keys: 'Ctrl+Alt+Delete', times: 1 })
})

it('takes other keys as text, and keeps the field while the text passes a common combination', async () => {
  const saved = showEditor('keyboard.press')
  await choose('Keys', 'Other keys')
  change('textbox', 'Key names', 'Win')
  change('textbox', 'Key names', 'Win+')
  const field = screen.getByRole('textbox', { name: 'Key names' })
  expect(field).toHaveAccessibleDescription(/Write keys with a plus sign between them/)
  change('textbox', 'Key names', 'Win+R')
  expect(field).not.toHaveAccessibleDescription(/Write keys with a plus sign between them/)
  expect(saved()).toMatchObject({ keys: 'Win+R' })

  await choose('Keys', 'Tab')
  expect(saved()).toMatchObject({ keys: 'Tab' })
  expect(screen.queryByRole('textbox')).toBeNull()
})

it('shows saved keys that are not in the list, and marks ones that no step can press', () => {
  showEditor('keyboard.press', { keys: 'Ctrl+Nope' })
  const field = screen.getByRole('textbox', { name: 'Key names' })
  expect(field).toHaveValue('Ctrl+Nope')
  expect(field).toHaveAccessibleDescription(/such as Ctrl\+Alt\+Delete, Win or F5/)
})

it('leaves keys from a workflow input to the binding', () => {
  showEditor('keyboard.press', { keys: { $input: 'shortcut' }, times: 1 }, { keys: { type: 'string' } })
  expect(screen.getByText('shortcut')).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'Key names' })).toBeNull()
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
