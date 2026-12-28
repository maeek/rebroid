import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { WorkflowMachineTypeContext } from '../../steps/shared/workflow-machine-type'
import { waitForMachineStateAction } from './wait-for-state.action'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const showStates = async (type: WorkflowMachineType, state = 'running') => {
  render(
    <WorkflowMachineTypeContext.Provider value={type}>
      <waitForMachineStateAction.Editor
        commands={[]}
        input={{ state }}
        uiState={{}}
        patchInput={vi.fn()}
        replaceInput={vi.fn()}
        patchUiState={vi.fn()}
      />
    </WorkflowMachineTypeContext.Provider>
  )
  const field = screen.getByRole('combobox', { name: /^Wait until/ })
  fireEvent.click(field)
  return { field, states: (await screen.findAllByRole('option')).map(option => option.textContent) }
}

it('offers the states of a container, and speaks of one', async () => {
  const { field, states } = await showStates('docker')
  expect(states).toEqual(['Is running', 'Is shut off', 'Passes its health check'])
  expect(field).toHaveAccessibleName('Wait until the container')
  expect(field).toHaveAccessibleDescription('The program in the container may still be starting.')
})

it('offers the states of a virtual machine', async () => {
  const { field, states } = await showStates('virtual-machine')
  expect(states).toEqual(['Is running', 'Is shut off', 'Has a guest agent that answers'])
  expect(field).toHaveAccessibleName('Wait until the machine')
})

it('keeps a state of another type in view, and marks it', async () => {
  const { field, states } = await showStates('docker', 'guest-agent')
  expect(states).toContain('Has a guest agent that answers')
  expect(field).toHaveAccessibleDescription(/The awaited state does not exist on Docker containers/)
})
