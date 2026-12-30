import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { ShellUserProvider } from '@/shared/model/shell-user-context'
import { AddDeviceChooser, AddDeviceChooserLoading } from './add-device-chooser'

it('offers one card per available kind, each linking to its setup', () => {
  render(<AddDeviceChooser kinds={['android', 'external']} />)
  expect(within(screen.getByRole('group', { name: 'Machine kinds' })).getAllByRole('link')).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'Android device' })).toHaveAttribute('href', '/machines/new/android')
  expect(screen.getByRole('link', { name: 'External Android' })).toHaveAttribute('href', '/machines?connect=external')
})

it('leaves out a kind that is not available', () => {
  render(<AddDeviceChooser kinds={['android']} />)
  expect(screen.getByRole('link', { name: 'Android device' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'External Android' })).toBeNull()
  expect(screen.queryByRole('link', { name: /virtual machine/i })).toBeNull()
})

it('shows the cards of the account while the page loads', () => {
  const features = ['feature.android', 'feature.virtual-machines'].map(key => ({ key, effective: true }))
  render(
    <FeatureFlagsProvider manifest={{ revision: 1, features } as never}>
      <ShellUserProvider
        user={{
          name: 'Ada',
          avatarDataUrl: null,
          isPlatformAdmin: false,
          permissions: { 'virtual-machines:view': true, 'virtual-machines:create': true }
        }}
      >
        <AddDeviceChooserLoading />
      </ShellUserProvider>
    </FeatureFlagsProvider>
  )
  expect(screen.getByRole('link', { name: 'Virtual machine' })).toHaveAttribute('href', '/machines/new/vm')
  const kinds = screen.getAllByRole('link').filter(link => link.getAttribute('href')?.startsWith('/machines/new/'))
  expect(kinds).toHaveLength(1)
})
