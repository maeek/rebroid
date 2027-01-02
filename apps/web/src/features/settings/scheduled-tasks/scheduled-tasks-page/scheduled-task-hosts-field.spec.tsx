import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ScheduledTaskHostsField } from './scheduled-task-hosts-field'
import type { TaskHosts } from './schedule-utils'

const attic = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'
const removed = '7d1f4dc5-4d54-4c5a-8b54-69f1be8c5a21'
const hosts = [
  { id: 'local', name: 'This machine' },
  { id: attic, name: 'attic', connected: false }
]

const open = (initial: TaskHosts) => {
  const onChange = vi.fn()
  const Form = () => {
    const [value, setValue] = useState(initial)
    return (
      <ScheduledTaskHostsField
        hosts={hosts}
        value={value}
        modified={false}
        onChange={next => {
          onChange(next)
          setValue(next)
        }}
      />
    )
  }
  render(<Form />)
  return onChange
}
const box = (name: RegExp) => screen.getByRole('checkbox', { name })

it('chooses agents, also one that is away', () => {
  const onChange = open(['local'])
  expect(box(/This machine/)).toBeChecked()
  fireEvent.click(box(/attic/))
  expect(onChange).toHaveBeenLastCalledWith(['local', attic])
  fireEvent.click(box(/attic/))
  fireEvent.click(box(/This machine/))
  expect(onChange).toHaveBeenLastCalledWith([])
  expect(screen.getByText('Choose at least one agent.')).toBeVisible()
})

it('lists a chosen agent that is gone, so that it can be left out', () => {
  const onChange = open(['local', removed])
  fireEvent.click(box(/no longer there/))
  expect(onChange).toHaveBeenLastCalledWith(['local'])
})

it('starts from all agents when a choice is narrowed', () => {
  const onChange = open('all')
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('radio', { name: 'Chosen agents' }))
  expect(onChange).toHaveBeenLastCalledWith(['local', attic])
})
