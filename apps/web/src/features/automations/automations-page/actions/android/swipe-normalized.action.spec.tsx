import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { defaultStep } from '../../editor/builder-utils'
import { AutomationStepEditor } from '../../steps/editors/automation-step-editor'
import type { AutomationActionStepForm } from '../../editor/step-form'

const showEditor = () => {
  let step = defaultStep('screen.swipe') as AutomationActionStepForm
  const Editor = () => {
    const [current, setCurrent] = useState(step)
    return (
      <AutomationStepEditor
        step={current}
        commands={[]}
        stepOptions={[]}
        onChange={next => {
          step = next as AutomationActionStepForm
          setCurrent(step)
        }}
      />
    )
  }
  render(<Editor />)
  return () => JSON.parse(step.withJson) as Record<string, unknown>
}

it('picks one direction of a swipe and keeps its points when they become custom', () => {
  const saved = showEditor()
  expect(screen.getByRole('radiogroup', { name: 'Swipe direction' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Up' })).toBeChecked()

  fireEvent.click(screen.getByRole('radio', { name: 'Right' }))
  expect(screen.getByRole('radio', { name: 'Right' })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'Up' })).not.toBeChecked()
  const right = { start: { x: 0.2, y: 0.5 }, end: { x: 0.8, y: 0.5 }, durationMs: 300 }
  expect(saved()).toEqual(right)
  expect(screen.queryByRole('spinbutton', { name: 'Start X' })).toBeNull()

  fireEvent.click(screen.getByRole('radio', { name: 'Custom' }))
  expect(screen.getByRole('radio', { name: 'Custom' })).toBeChecked()
  expect(screen.getByRole('spinbutton', { name: 'Start X' })).toBeInTheDocument()
  expect(saved()).toEqual(right)
})
