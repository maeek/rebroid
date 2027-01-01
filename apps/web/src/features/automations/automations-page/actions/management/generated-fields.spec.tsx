/* eslint-disable testing-library/no-node-access -- Whether a field is drawn is asked for hundreds of them by their path. */
import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { managementCommand, managementCommands, nativeCommand } from '@/test/workflow-commands'
import {
  AutomationInputContext,
  WorkflowInputDeclarationsContext
} from '../../steps/value-ref/automation-input-bindings'
import { hasWideForm } from './form-layouts'
import { GeneratedFields } from './generated-fields'
import { formOf, leavesOf } from './management-schema'
import type { WorkflowResource } from '@/shared/contracts/workflow-resources'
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

it('offers a yes or no of a list in words, also one that is stored as text', async () => {
  const onChange = vi.fn()
  render(
    <Form
      command={managementCommand('rebroid.docker.listImages')}
      input={{ used: 'false' }}
      onChange={onChange}
    />
  )
  const use = screen.getByRole('combobox', { name: 'Use' })
  expect(use).toHaveTextContent('Unused')
  const choose = async (name: string) => {
    fireEvent.click(use)
    const option = await screen.findByRole('option', { name })
    fireEvent.mouseMove(option)
    fireEvent.click(option)
  }
  await choose('In use')
  expect(onChange).toHaveBeenLastCalledWith({ used: true })
  await choose('Any')
  expect(onChange).toHaveBeenLastCalledWith({})
})

describe('the step that runs another workflow', () => {
  const run = nativeCommand('workflow.run', {
    inputSchema: {
      type: 'object',
      properties: {
        workflow: { type: 'object' },
        machine: { type: 'object' },
        inputs: { type: 'object', additionalProperties: { type: 'string' } }
      }
    }
  })
  const workflows: WorkflowResource[] = [
    {
      ref: { id: 'tests' },
      name: 'Tests',
      runs: {
        machineType: 'virtual-machine',
        inputs: [
          { key: 'branch', type: 'text', required: true },
          { key: 'mode', type: 'text', default: 'fast' },
          { key: 'token', type: 'secret', required: true }
        ]
      }
    },
    { ref: { id: 'alone' }, name: 'Alone', runs: { machineType: null, inputs: [{ key: 'branch', type: 'text' }] } }
  ]
  const machine = { kind: 'virtual-machine', hostId: 'h1', uuid: 'u1' }
  const form = (input: Record<string, unknown>) => {
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(Response.json(actionOk({ items: url.includes('/workflow?') ? workflows : [] })))
    )
    const onChange = vi.fn()
    render(
      <Form
        command={run}
        input={input}
        onChange={onChange}
      />
    )
    return onChange
  }

  it('asks for what that workflow needs', async () => {
    const onChange = form({ workflow: { id: 'tests' } })
    fireEvent.change(await screen.findByRole('textbox', { name: /^branch/ }), { target: { value: 'main' } })
    expect(onChange).toHaveBeenLastCalledWith({ workflow: { id: 'tests' }, inputs: { branch: 'main' } })
    expect(screen.getByRole('textbox', { name: 'mode' })).toHaveAttribute('placeholder', 'fast')
    expect(screen.queryByRole('textbox', { name: /token/ })).toBeNull()
    expect(screen.getByRole('button', { name: /^Virtual machine/ })).toBeVisible()
    expect(screen.queryByText('Type of machine')).toBeNull()

    // Another workflow takes over only what it has too.
    fireEvent.click(screen.getByRole('button', { name: /^Workflow/ }))
    fireEvent.click(await screen.findByRole('option', { name: /Alone/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      workflow: { id: 'alone', label: 'Alone' },
      inputs: { branch: 'main' }
    })
    expect(screen.queryByRole('button', { name: /^Virtual machine/ })).toBeNull()
  })

  it('shows what the workflow no longer takes until somebody removes it', async () => {
    const onChange = form({ workflow: { id: 'alone' }, machine, inputs: { old: '1' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Remove old' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove Machine' }))
    expect(onChange).toHaveBeenLastCalledWith({ workflow: { id: 'alone' } })
  })

  it('takes names and values while only the run knows the workflow', () => {
    form({ workflow: { $input: 'which' }, inputs: { branch: 'main' } })
    expect(screen.getByDisplayValue('branch')).toBeVisible()
    expect(screen.getByDisplayValue('main')).toBeVisible()
  })
})
