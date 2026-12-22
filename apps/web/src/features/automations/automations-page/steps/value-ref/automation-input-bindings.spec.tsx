import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TextField } from '../../actions/shared/action-fields'
import { AutomationInputContext, WorkflowInputDeclarationsContext } from './automation-input-bindings'
import type { AutomationCommand } from '@/shared/contracts/automation'

const previous = {
  id: 'check',
  label: 'Check display',
  outputs: [
    { key: 'summary', label: 'Summary', type: 'string' as const, description: 'Result' },
    { key: 'count', label: 'Count', type: 'number' as const, description: 'Matches' }
  ]
}

function Field({
  uses,
  field = 'text',
  patch = vi.fn()
}: {
  uses: string
  field?: string
  patch?: (value: unknown) => void
}) {
  const [value, setValue] = useState<unknown>('Original text')
  const command: AutomationCommand = {
    uses,
    label: uses,
    description: '',
    requiredPermissions: [],
    administratorOnly: false,
    needs: ['android'],
    inputSchema: { properties: { [field]: { type: 'string' } } },
    outputs: [],
    editor: { inputDefaults: {}, inputFieldOrder: [field], yamlSnippetFields: [] }
  }
  return (
    <WorkflowInputDeclarationsContext.Provider
      value={[
        { key: 'releaseName', type: 'text', default: 'unshown default' },
        { key: 'passphrase', type: 'secret' }
      ]}
    >
      <AutomationInputContext.Provider
        value={{
          command,
          input: { [field]: value },
          stepOptions: [previous],
          patchInput: change => {
            patch(change)
            setValue(change[field])
          }
        }}
      >
        <TextField
          field={field}
          label='Value'
          value={typeof value === 'string' ? value : ''}
          onChange={setValue}
        />
      </AutomationInputContext.Provider>
    </WorkflowInputDeclarationsContext.Provider>
  )
}

it('offers compatible workflow inputs and step outputs and restores the fixed value', async () => {
  const patch = vi.fn()
  render(
    <Field
      uses='screen.typeText'
      patch={patch}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Use input or output for Value' }))
  expect(await screen.findByRole('option', { name: /releaseName/ })).toBeVisible()
  expect(screen.getByRole('option', { name: /Summary/ })).toBeVisible()
  expect(screen.queryByRole('option', { name: /Count|passphrase/ })).toBeNull()
  expect(screen.queryByText('unshown default')).toBeNull()
  fireEvent.click(screen.getByRole('option', { name: /releaseName/ }))
  expect(patch).toHaveBeenLastCalledWith({ text: { $input: 'releaseName' } })
  expect(screen.getByRole('status', { name: 'Value' })).toHaveTextContent('Text input')
  // The picker returns focus to its trigger once it has closed.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Change source for Value' })).toHaveFocus())
  fireEvent.click(screen.getByRole('button', { name: 'Use a fixed value for Value' }))
  expect(screen.getByRole('textbox', { name: 'Value' })).toHaveValue('Original text')
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Value' })).toHaveFocus())
})

it('binds a secret by key in a supported assertion', async () => {
  const patch = vi.fn()
  render(
    <Field
      uses='android.assertTextExists'
      patch={patch}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Use input or output for Value' }))
  fireEvent.click(await screen.findByRole('option', { name: /passphrase/ }))
  expect(patch).toHaveBeenLastCalledWith({ text: { $input: 'passphrase' } })
  expect(screen.getByRole('status', { name: 'Value' })).toHaveTextContent('Secret input')
})

it.each([
  ['android.adbShell', 'command'],
  ['ai.run', 'prompt'],
  ['android.viewerCommand', 'command']
])('does not offer workflow inputs for %s.%s', (uses, field) => {
  render(
    <Field
      uses={uses}
      field={field}
    />
  )
  expect(screen.queryByRole('button', { name: 'Use input or output for Value' })).toBeNull()
})
