import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { NumberInput } from './number-input'

const Field = ({
  initial,
  ...props
}: { initial: string } & Omit<React.ComponentProps<typeof NumberInput>, 'value'>) => {
  const [value, setValue] = useState(initial)
  return (
    <NumberInput
      id='amount'
      aria-label='Amount'
      value={value}
      onChange={event => setValue(event.target.value)}
      {...props}
    />
  )
}

const field = () => screen.getByRole('spinbutton', { name: 'Amount' })
const press = (name: 'Increase' | 'Decrease') => fireEvent.click(screen.getByRole('button', { name }))

describe('NumberInput', () => {
  it('changes by one step and stops at its limits', () => {
    render(
      <Field
        initial='1.5'
        min={1}
        max={2}
        step={0.5}
      />
    )
    press('Increase')
    expect(field()).toHaveValue(2)
    expect(screen.getByRole('button', { name: 'Increase' })).toBeDisabled()
    press('Decrease')
    press('Decrease')
    expect(field()).toHaveValue(1)
    expect(screen.getByRole('button', { name: 'Decrease' })).toBeDisabled()
  })

  it('adds without the rounding error of binary fractions', () => {
    render(
      <Field
        initial='0.2'
        step={0.1}
      />
    )
    press('Increase')
    expect(field()).toHaveValue(0.3)
  })

  it('steps with the arrow keys as with the buttons, to the next whole step', () => {
    render(
      <Field
        initial='0.7'
        min={0.01}
        buttonMin={0.5}
        buttonStep={0.5}
        step='any'
      />
    )
    fireEvent.keyDown(field(), { key: 'ArrowUp' })
    expect(field()).toHaveValue(1)
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(field()).toHaveValue(0.5)
  })

  it('starts an empty field at its minimum', () => {
    render(
      <Field
        initial=''
        min={16}
      />
    )
    press('Increase')
    expect(field()).toHaveValue(16)
  })

  it('reads its unit with the value, and only while it has one', () => {
    render(
      <Field
        initial='5'
        unit='seconds'
      />
    )
    expect(field()).toHaveAccessibleDescription('seconds')
    fireEvent.change(field(), { target: { value: '' } })
    expect(field()).not.toHaveAccessibleDescription()
  })
})
