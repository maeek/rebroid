import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { defaultConditionStep, defaultStep } from './builder-utils'
import { WorkflowInputsProvider, WorkflowInputSettings } from './workflow-input-settings'
import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

function setup(inputs: WorkflowInputDeclaration[], configured: string[] = []) {
  const onInputs = vi.fn()
  const nested = defaultConditionStep()
  nested.elseSteps = [
    {
      ...defaultStep('android.assertTextExists', 1),
      id: 'check-message',
      withJson: JSON.stringify({ text: { $input: 'message' } })
    }
  ]
  render(
    <WorkflowInputsProvider
      inputs={inputs}
      configured={configured}
      changes={{}}
      onInputs={onInputs}
      groupEditorChanges={edit => edit()}
    >
      <WorkflowInputSettings steps={[nested]} />
    </WorkflowInputsProvider>
  )
  return { onInputs }
}

it('validates new keys before adding them to the workflow draft', () => {
  const { onInputs } = setup([{ key: 'name', type: 'text' }])
  fireEvent.click(screen.getByRole('button', { name: 'Add input' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Add workflow input' }))
  const key = dialog.getByRole('textbox', { name: 'Input key' })
  const add = dialog.getByRole('button', { name: 'Add input' })
  for (const invalid of ['constructor', 'not valid', 'name']) {
    fireEvent.change(key, { target: { value: invalid } })
    fireEvent.click(add)
    expect(key).toHaveAttribute('aria-invalid', 'true')
    expect(onInputs).not.toHaveBeenCalled()
  }
  fireEvent.change(key, { target: { value: 'releaseName' } })
  fireEvent.change(dialog.getByRole('textbox', { name: 'Default value' }), { target: { value: 'daily' } })
  fireEvent.click(add)
  expect(onInputs).toHaveBeenCalledWith([
    { key: 'name', type: 'text' },
    { key: 'releaseName', type: 'text', default: 'daily' }
  ])
})

it('edits the other inputs without the machine, whose key stays taken', () => {
  const full = Array.from({ length: 31 }, (_, index) => ({ key: `k${index}`, type: 'text' }) as const)
  const { onInputs } = setup([{ key: 'machine', type: 'android', required: true }, ...full])
  expect(screen.queryByText('machine')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Add input' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Add workflow input' }))
  const key = dialog.getByRole('textbox', { name: 'Input key' })
  const add = dialog.getByRole('button', { name: 'Add input' })
  fireEvent.change(key, { target: { value: 'machine' } })
  fireEvent.click(add)
  expect(key).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(key, { target: { value: 'last' } })
  fireEvent.click(add)
  expect(onInputs).toHaveBeenCalledWith([...full, { key: 'last', type: 'text' }])
})

it('protects declarations used in nested steps while allowing a required flag change', () => {
  const { onInputs } = setup([{ key: 'message', type: 'text' }])
  fireEvent.click(screen.getByRole('button', { name: 'Edit input message' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByRole('textbox', { name: 'Input key' })).toHaveAttribute('readonly')
  expect(dialog.getByRole('combobox', { name: 'Input type' })).toBeDisabled()
  expect(dialog.getByRole('button', { name: 'Remove input' })).toBeDisabled()
  expect(dialog.getByText(/check-message/)).toBeVisible()
  fireEvent.click(dialog.getByRole('switch', { name: 'Required at run time' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Apply changes' }))
  expect(onInputs).toHaveBeenCalledWith([{ key: 'message', type: 'text', required: true }])
})

it('keeps saved secrets write-only and leaves secret changes untouched when editing metadata', () => {
  const { onInputs } = setup([{ key: 'token', type: 'secret' }], ['token'])
  fireEvent.click(screen.getByRole('button', { name: 'Edit input token' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByRole('textbox', { name: 'Input key' })).toHaveAttribute('readonly')
  expect(dialog.getByRole('combobox', { name: 'Input type' })).toBeDisabled()
  expect(dialog.queryByLabelText('Replacement secret for token')).toBeNull()
  fireEvent.click(dialog.getByRole('switch', { name: 'Required at run time' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Apply changes' }))
  expect(onInputs).toHaveBeenCalledWith([{ key: 'token', type: 'secret', required: true }])
})
