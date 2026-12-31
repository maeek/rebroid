import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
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
