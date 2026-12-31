import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { defaultStep } from '../../editor/builder-utils'
import { AutomationStepEditor } from '../../steps/editors/automation-step-editor'
import type { AutomationActionStepForm } from '../../editor/step-form'

const showEditor = (input?: Record<string, unknown>) => {
  let step = defaultStep('container.exec') as AutomationActionStepForm
  if (input) step = { ...step, withJson: JSON.stringify(input), uiState: {} }
  const Editor = () => {
    const [current, setCurrent] = useState(step)
    return (
      <AutomationStepEditor
        step={current}
        commands={[]}
        stepOptions={[]}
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
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })

it('keeps no command while the line is not finished', () => {
  const saved = showEditor()
  type('Command', 'rm "/data/old')
  expect(saved().command).toEqual([])
  expect(screen.getByRole('textbox', { name: 'Command' })).toHaveAccessibleDescription(/Close the quotes/)
  type('Command', 'rm "/data/old files"')
  expect(saved().command).toEqual(['rm', '/data/old files'])
  expect(screen.getByRole('textbox', { name: 'Command' })).not.toHaveAccessibleDescription(/Close the quotes/)
})
