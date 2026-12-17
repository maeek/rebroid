import { machineIconKeys } from '@rebroid/core/machines/icons'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MachineIcon } from './machine-icon'

// The icon is decorative (aria-hidden), so it has no role to query by.
/* eslint-disable testing-library/no-node-access, testing-library/no-container */
describe('MachineIcon', () => {
  it.each(machineIconKeys)('draws the %s icon', key => {
    const { container } = render(<MachineIcon icon={key} />)
    expect(container.querySelector(`[data-machine-icon="${key}"] svg`)).not.toBeNull()
  })

  it.each([null, undefined, 'dropped-in-a-later-release'])('draws the desktop for %s', icon => {
    const { container } = render(<MachineIcon icon={icon} />)
    expect(container.querySelector('svg.tabler-icon-device-desktop')).not.toBeNull()
  })
})
