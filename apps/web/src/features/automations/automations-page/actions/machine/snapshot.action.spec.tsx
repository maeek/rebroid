import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { defaultStep } from '../../editor/builder-utils'
import { AutomationStepEditor } from '../../steps/editors/automation-step-editor'
import type { AutomationActionStepForm } from '../../editor/step-form'

const showEditor = (uses: string, locale: 'en' | 'pl' = 'en') => {
  let step = defaultStep(uses) as AutomationActionStepForm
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
  render(<Editor />, { wrapper: withIntl(locale) })
  return () => JSON.parse(step.withJson) as Record<string, unknown>
}
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })

it('names and describes a new snapshot', () => {
  const saved = showEditor('machine.createSnapshot')
  type('Snapshot name', 'before-update')
  type('Description', 'Works')
  expect(saved()).toEqual({ name: 'before-update', description: 'Works' })
  type('Description', '')
  expect(saved()).toEqual({ name: 'before-update' })
  expect(screen.queryByText('Reverting discards the current state')).not.toBeInTheDocument()
})

it('says that a revert discards the current state', () => {
  const saved = showEditor('machine.revertSnapshot')
  expect(screen.getByRole('status')).toHaveTextContent(/Reverting discards the current state/)
  type('Snapshot name', 'base')
  expect(saved()).toEqual({ name: 'base' })
})

it('says it in Polish', () => {
  showEditor('machine.revertSnapshot', 'pl')
  expect(screen.getByRole('status')).toHaveTextContent(/Przywrócenie odrzuca bieżący stan/)
})

it('refuses a name that no snapshot can have', () => {
  showEditor('machine.revertSnapshot')
  type('Snapshot name', 'before update')
  expect(screen.getByRole('textbox', { name: 'Snapshot name' })).toHaveAccessibleDescription(
    /Use letters, digits, dots, dashes and underscores/
  )
})

it('says that a deleted snapshot cannot be brought back', () => {
  const saved = showEditor('machine.deleteSnapshot')
  expect(screen.getByRole('status')).toHaveTextContent(/cannot be brought back/)
  type('Snapshot name', 'base')
  expect(saved()).toEqual({ name: 'base' })
})
