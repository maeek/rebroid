import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { AddDeviceChooser } from './add-device-chooser'

it('offers one card per available kind, each linking to its setup', () => {
  render(<AddDeviceChooser />)
  expect(within(screen.getByRole('group', { name: 'Machine kinds' })).getAllByRole('link')).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'Android device' })).toHaveAttribute('href', '/machines/new/android')
  expect(screen.getByRole('link', { name: 'External device' })).toHaveAttribute(
    'href',
    '/machines/new/android?kind=external'
  )
})

it('leaves out a kind that is not available and never shows unbuilt kinds', () => {
  render(<AddDeviceChooser kinds={['android']} />)
  expect(screen.getByRole('link', { name: 'Android device' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'External device' })).toBeNull()
  expect(screen.queryByRole('link', { name: /virtual machine|container/i })).toBeNull()
})
