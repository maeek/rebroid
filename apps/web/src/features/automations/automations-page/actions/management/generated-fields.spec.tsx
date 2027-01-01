/* eslint-disable testing-library/no-node-access -- Whether a field is drawn is asked for hundreds of them by their path. */
import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { managementCommand, managementCommands } from '@/test/workflow-commands'
import {
  AutomationInputContext,
  WorkflowInputDeclarationsContext
} from '../../steps/value-ref/automation-input-bindings'
import { hasWideForm } from './form-layouts'
import { GeneratedFields } from './generated-fields'
import { formOf, leavesOf } from './management-schema'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

function Form({
  command,
  input = {},
  onChange = () => undefined
}: {
  command: WorkflowCommand
  input?: Record<string, unknown>
  onChange?: (next: Record<string, unknown>) => void
}) {
  const [value, setValue] = useState(input)
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  return (
    <QueryClientProvider client={client}>
      <WorkflowInputDeclarationsContext
        value={[
          { key: 'machineName', type: 'text' },
          { key: 'password', type: 'secret' }
        ]}
      >
        <AutomationInputContext value={{ command, input: value, stepOptions: [], patchInput: () => undefined }}>
          <GeneratedFields
            command={command}
            input={value}
            onChange={next => {
              setValue(next)
              onChange(next)
            }}
          />
        </AutomationInputContext>
      </WorkflowInputDeclarationsContext>
    </QueryClientProvider>
  )
}

const drawn = () =>
  new Set(
    [...document.querySelectorAll<HTMLElement>('[data-management-field]')].map(
      element => element.dataset.managementField ?? ''
    )
  )

it('draws every field of every step', () => {
  vi.stubGlobal('fetch', () => new Promise(() => undefined))
  const missing: string[] = []
  for (const command of managementCommands) {
    const { unmount } = render(<Form command={command} />)
    if (hasWideForm(command.uses)) fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    document.querySelectorAll('details').forEach(details => {
      details.open = true
    })
    const names = drawn()
    for (const { path } of leavesOf(formOf(command)))
      // What is in an object that can be left out shows once it is turned on.
      if (!path.some((_, index) => names.has(path.slice(0, index + 1).join('.'))))
        missing.push(`${command.uses} ${path.join('.')}`)
    unmount()
  }
  expect(missing).toEqual([])
}, 60_000)

it('writes what somebody fills in, and takes an emptied field out', () => {
  const onChange = vi.fn()
  render(
    <Form
      command={managementCommand('rebroid.vm.createFromTemplate')}
      onChange={onChange}
    />
  )
  const name = screen.getByRole('textbox', { name: 'Display name' })
  fireEvent.change(name, { target: { value: 'build-01' } })
  expect(onChange).toHaveBeenLastCalledWith({ displayName: 'build-01' })
  fireEvent.change(name, { target: { value: '' } })
  expect(onChange).toHaveBeenLastCalledWith({})
})

it('takes only a secret input where a password goes', async () => {
  const onChange = vi.fn()
  render(
    <Form
      command={managementCommand('rebroid.backup.create')}
      onChange={onChange}
    />
  )
  expect(screen.queryByRole('textbox', { name: /Passphrase/ })).toBeNull()
  fireEvent.click(screen.getByRole('combobox', { name: /Passphrase/ }))
  fireEvent.click(await screen.findByRole('option', { name: 'password' }))
  expect(onChange).toHaveBeenLastCalledWith({ passphrase: { $input: 'password' } })
})

it('keeps the name of an object that is gone', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json(actionOk({ items: [] }))))
  render(
    <Form
      command={managementCommand('rebroid.vm.delete')}
      input={{ machine: { kind: 'virtual-machine', hostId: 'h1', uuid: 'u1', label: 'Build server' } }}
    />
  )
  const machine = screen.getByRole('button', { name: /^Virtual machine/ })
  expect(machine).toHaveAccessibleDescription(/Build server/)
  await waitFor(() => expect(screen.getByText('No longer exists')).toBeVisible())
})
