import { useState } from 'react'
import { afterRunOf } from '@rebroid/core/automation/end-settings'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { WorkflowSettingsContext } from '../shared/workflow-settings-context'
import { AfterRunSetting } from './after-run-setting'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

const definition: AutomationDefinition = {
  apiVersion: 'rebroid.io/automation/v3',
  kind: 'Workflow',
  metadata: { name: 'Check' },
  spec: { steps: [{ id: 'create', uses: 'rebroid.vm.createFromTemplate', with: { start: true } }] }
}

function Setting() {
  const [value, setValue] = useState(definition)
  return (
    <>
      <output>{afterRunOf(value, 'create')}</output>
      <WorkflowSettingsContext value={{ definition: value, edit: change => setValue(change) }}>
        <AfterRunSetting stepId='create' />
      </WorkflowSettingsContext>
      <button
        type='button'
        onClick={() =>
          setValue(({ spec, ...rest }) => ({
            ...rest,
            spec: {
              steps: spec.steps.map(step =>
                'type' in step && step.type === 'always'
                  ? { ...step, steps: [...step.steps, ...step.steps.map(item => ({ ...item, id: `${item.id}-2` }))] }
                  : step
              )
            }
          }))
        }
      >
        Change by hand
      </button>
    </>
  )
}

it('starts undecided, writes the clean-up, and leaves one that was changed by hand alone', () => {
  render(<Setting />)
  expect(screen.queryByRole('radio', { checked: true })).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: 'Delete if it succeeded' }))
  expect(screen.getByRole('status')).toHaveTextContent('delete-if-succeeded')
  fireEvent.click(screen.getByRole('button', { name: 'Change by hand' }))
  expect(screen.getByText(/^Custom\./)).toBeVisible()
  expect(screen.queryByRole('radio')).toBeNull()
})
