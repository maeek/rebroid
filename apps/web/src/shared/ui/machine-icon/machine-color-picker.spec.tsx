// @vitest-environment jsdom

import { machineColorKeys } from '@rebroid/core/machines/colors'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MachineColorField } from './machine-color-picker'

describe('machine color picker', () => {
  it('offers Automatic first, with the letter that decides it, then every color by name', () => {
    render(
      <MachineColorField
        name=' web server'
        value={null}
        onChange={vi.fn()}
      />
    )
    expect(screen.getByRole('radiogroup', { name: 'Color' })).toHaveAccessibleDescription(
      'Automatic follows the first letter of the name.'
    )
    const swatches = screen.getAllByRole('radio')
    expect(swatches).toHaveLength(machineColorKeys.length + 1)
    expect(swatches[0]).toHaveAccessibleName('Automatic')
    expect(swatches[0]).toHaveTextContent('W')
    expect(swatches[0]).toBeChecked()
    expect(new Set(swatches.map(swatch => swatch.getAttribute('aria-label'))).size).toBe(swatches.length)
  })

  it('reports a color by its key and Automatic as null', () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <MachineColorField
        name='web'
        value={null}
        onChange={onChange}
      />
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Teal' }))
    expect(onChange).toHaveBeenLastCalledWith('teal')
    rerender(
      <MachineColorField
        name='web'
        value='teal'
        onChange={onChange}
      />
    )
    expect(screen.getByRole('radio', { name: 'Teal' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'Automatic' }))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it('shows a key of another release as Automatic', () => {
    render(
      <MachineColorField
        name=''
        value='dropped-later'
        onChange={vi.fn()}
      />
    )
    expect(screen.getByRole('radio', { name: 'Automatic' })).toBeChecked()
  })
})
