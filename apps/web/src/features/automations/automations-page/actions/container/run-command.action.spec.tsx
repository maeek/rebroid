import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { defaultStep } from '../../editor/builder-utils'
import { AutomationStepEditor } from '../../steps/editors/automation-step-editor'
import type { AutomationActionStepForm } from '../../editor/builder-utils'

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

it('makes an argument list of one line and shows it in the options', () => {
  const saved = showEditor()
  type('Command', `sh -c 'echo "$HOME" | wc'  last`)
  expect(saved()).toEqual({ command: ['sh', '-c', 'echo "$HOME" | wc', 'last'], timeoutMs: 60_000 })
  // Spaces stay as typed.
  expect(screen.getByRole('textbox', { name: 'Command' })).toHaveValue(`sh -c 'echo "$HOME" | wc'  last`)
  const entries = within(screen.getByRole('list', { name: 'Program and arguments', hidden: true }))
  expect(entries.getAllByRole('listitem', { hidden: true }).map(entry => entry.lastChild?.textContent)).toEqual([
    'sh',
    '-c',
    'echo "$HOME" | wc',
    'last'
  ])
})

it('keeps no command while the line is not finished', () => {
  const saved = showEditor()
  type('Command', 'rm "/data/old')
  expect(saved().command).toEqual([])
  expect(screen.getByRole('textbox', { name: 'Command' })).toHaveAccessibleDescription(/Close the quotes/)
  type('Command', 'rm "/data/old files"')
  expect(saved().command).toEqual(['rm', '/data/old files'])
  expect(screen.getByRole('textbox', { name: 'Command' })).not.toHaveAccessibleDescription(/Close the quotes/)
})

it('leaves an emptied user and folder out, and shows a saved command as a line', () => {
  const saved = showEditor({ command: ['ls', 'my files'], user: 'app', timeoutMs: 5_000 })
  expect(screen.getByRole('textbox', { name: 'Command' })).toHaveValue("ls 'my files'")
  expect(screen.getByText('· User, Custom timeout')).toBeInTheDocument()
  type('User', '')
  expect(saved()).toEqual({ command: ['ls', 'my files'], timeoutMs: 5_000 })
  type('Working directory', 'data')
  expect(screen.getByRole('textbox', { name: 'Working directory' })).toHaveAccessibleDescription(/absolute path/)
})

it('lets no phone keyboard correct what the container gets', () => {
  showEditor()
  for (const name of ['Command', 'User', 'Working directory']) {
    const field = screen.getByRole('textbox', { name, hidden: true })
    expect(field).toHaveAttribute('autocapitalize', 'none')
    expect(field).toHaveAttribute('autocorrect', 'off')
    expect(field).toHaveAttribute('spellcheck', 'false')
  }
})
