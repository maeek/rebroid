// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CpuGrid } from './cpu-grid'

it('selects one total across a large CPU grid and follows external edits', () => {
  const onChange = vi.fn()
  const props = { label: 'Virtual CPUs', capacity: 256, disabled: false, onChange }
  const { rerender } = render(
    <CpuGrid
      title='Quick selection'
      hint='Choose a count'
      {...props}
      value={8}
    />
  )
  expect(screen.getAllByRole('radio')).toHaveLength(256)
  fireEvent.click(screen.getByLabelText('256 vCPU'))
  expect(onChange).toHaveBeenCalledWith(256)
  rerender(
    <CpuGrid
      title='Quick selection'
      hint='Choose a count'
      {...props}
      value={512}
    />
  )
  expect(screen.getByLabelText('512 vCPU')).toBeChecked()
  expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1)
})
it('keeps the host grid available when the numeric input is cleared', () => {
  const onChange = vi.fn()
  render(
    <CpuGrid
      title='Quick selection'
      hint='Choose a count'
      label='Virtual CPUs'
      capacity={16}
      disabled
      value={NaN}
      onChange={onChange}
    />
  )
  expect(screen.getByLabelText('16 vCPU')).toBeDisabled()
  expect(onChange).not.toHaveBeenCalled()
})

it.each([
  [8, 44, 8],
  [16, 40, 8],
  [32, 36, 8],
  [64, 32, 16],
  [256, 22, 32]
])('sizes the grid for %i CPUs', (capacity, side, columns) => {
  render(
    <CpuGrid
      title='Quick selection'
      hint='Choose a count'
      label='Virtual CPUs'
      capacity={capacity}
      value={8}
      disabled={false}
      onChange={vi.fn()}
    />
  )
  expect(screen.getByRole('radiogroup')).toHaveStyle({ width: `${columns * (side + 4) - 4}px` })
})
