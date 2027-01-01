import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { managementCommands, nativeCommand } from '@/test/workflow-commands'
import { defaultStep } from '../../editor/builder-utils'
import { parseStepInput } from '../shared/automation-step-utils'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { AutomationStepEditor } from './automation-step-editor'
import type { AutomationActionStepForm } from '../../editor/step-form'

const snapshot = nativeCommand('machine.createSnapshot', {
  needs: ['snapshots'],
  inputSchema: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } } }
})
const commands = [snapshot, ...managementCommands]
const other = { kind: 'virtual-machine', hostId: 'h1', uuid: 'u2' }

function Editor({ onChange }: { onChange: (step: AutomationActionStepForm) => void }) {
  const [step, setStep] = useState<AutomationActionStepForm>(() => ({
    ...defaultStep(snapshot),
    withJson: JSON.stringify({ name: 'before-update' })
  }))
  const [client] = useState(() => new QueryClient())
  return (
    <QueryClientProvider client={client}>
      <WorkflowMachineTypeContext value='virtual-machine'>
        <AutomationStepEditor
          step={step}
          commands={commands}
          stepOptions={[]}
          onChange={next => {
            setStep(next)
            onChange(next)
          }}
        />
      </WorkflowMachineTypeContext>
    </QueryClientProvider>
  )
}

it('becomes the step for another machine and back, and keeps what was filled in', async () => {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(Response.json(actionOk({ items: [{ ref: other, name: 'Build server' }] })))
  )
  const onChange = vi.fn<(step: AutomationActionStepForm) => void>()
  render(<Editor onChange={onChange} />)
  const last = () => {
    const step = onChange.mock.lastCall![0]
    return { uses: step.uses, input: parseStepInput(step) }
  }

  fireEvent.click(screen.getByRole('button', { name: 'Machine' }))
  fireEvent.click(await screen.findByRole('option', { name: /Build server/ }))
  expect(last()).toEqual({
    uses: 'rebroid.vm.createSnapshot',
    input: { machine: { ...other, label: 'Build server' }, name: 'before-update' }
  })

  fireEvent.click(await screen.findByRole('button', { name: /^Virtual machine/ }))
  fireEvent.click(await screen.findByRole('option', { name: /Current machine/ }))
  expect(last()).toEqual({ uses: 'machine.createSnapshot', input: { name: 'before-update' } })
})
