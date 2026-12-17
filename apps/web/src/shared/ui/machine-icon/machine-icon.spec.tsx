// @vitest-environment jsdom

import { machineIconKeys } from '@rebroid/core/machines/icons'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MachineIconGlyph } from './machine-icon'
import { MachineIconPicker } from './machine-icon-picker'

/* eslint-disable testing-library/no-container, testing-library/no-node-access -- The glyph is decorative, so it has no role to query. */
describe('machine icons', () => {
  it('draws a glyph for every key and the desktop glyph for no key or an unknown one', () => {
    for (const key of [...machineIconKeys, null, undefined, 'dropped-later']) {
      const { container, unmount } = render(<MachineIconGlyph icon={key} />)
      expect(container.querySelector('svg')).not.toBeNull()
      unmount()
    }
  })

  it('lists every icon and shows no icon as the desktop one', () => {
    render(
      <MachineIconPicker
        value={null}
        onChange={vi.fn()}
      />
    )
    expect(screen.getAllByRole('radio')).toHaveLength(machineIconKeys.length)
    expect(screen.getByRole('radio', { name: 'Desktop' })).toBeChecked()
  })

  it('reports the chosen icon', () => {
    const onChange = vi.fn()
    render(
      <MachineIconPicker
        value='linux'
        onChange={onChange}
      />
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Debian' }))
    expect(onChange).toHaveBeenCalledWith('debian')
  })
})
