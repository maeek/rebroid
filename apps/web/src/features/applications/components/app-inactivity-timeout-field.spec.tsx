import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppInactivityTimeoutField } from './app-inactivity-timeout-field'

const Field = ({ initial }: { initial: string }) => {
  const [values, setValues] = useState({ inactivityTimeoutSeconds: initial })
  return (
    <>
      <AppInactivityTimeoutField
        values={values}
        onChange={setValues}
      />
      <output>{values.inactivityTimeoutSeconds}</output>
    </>
  )
}

const timeout = () => screen.getByRole('spinbutton', { name: 'Inactivity timeout' })
const keepRunning = () => screen.getByRole('switch', { name: 'Keep running' })
const seconds = () => screen.getByRole('status').textContent

describe('AppInactivityTimeoutField', () => {
  it('edits the stored seconds as minutes', () => {
    render(<Field initial='90' />)
    expect(timeout()).toHaveValue(1.5)
    fireEvent.change(timeout(), { target: { value: '30' } })
    expect(seconds()).toBe('1800')
  })

  it('keeps the device running with a switch and returns to the previous timeout', () => {
    render(<Field initial='1800' />)
    fireEvent.click(keepRunning())
    expect(seconds()).toBe('-1')
    expect(timeout()).toBeDisabled()
    expect(timeout()).toHaveValue(30)
    fireEvent.click(keepRunning())
    expect(seconds()).toBe('1800')
  })

  it('offers the platform default when the device was saved to keep running', () => {
    render(<Field initial='-1' />)
    expect(keepRunning()).toBeChecked()
    fireEvent.click(keepRunning())
    expect(seconds()).toBe('900')
  })
})
