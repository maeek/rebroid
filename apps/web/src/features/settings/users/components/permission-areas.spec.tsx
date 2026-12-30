import { useState, type ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { resolveEffectiveAccess } from '@/shared/permissions/effective-access'
import { defaultUserPermissions } from '@/shared/permissions/permissions'
import { filterGridByText } from '@/shared/testing/filter-grid-by-text'
import { previewFeature } from '@/shared/testing/preview-features'
import { EffectivePermissions } from './effective-permissions'
import { PermissionAreas } from './permission-areas'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'
import type { PermissionMap } from '@/shared/permissions/permissions'

const show = (content: ReactNode, manifest: FeatureFlagManifest | null = null) =>
  render(<FeatureFlagsProvider manifest={manifest}>{content}</FeatureFlagsProvider>)

const Harness = ({ initial }: { initial: PermissionMap }) => {
  const [permissions, setPermissions] = useState(initial)
  return (
    <>
      <PermissionAreas
        permissions={permissions}
        saved={initial}
        onChange={setPermissions}
      />
      <output data-testid='payload'>{JSON.stringify(permissions)}</output>
    </>
  )
}
const payload = (): unknown => JSON.parse(screen.getByTestId('payload').textContent)

const area = (name: string) => within(screen.getByRole('region', { name }))
const open = (name: string) => fireEvent.click(area(name).getByRole('button', { name: new RegExp(`^${name}`) }))
const level = (name: string, option: string) =>
  within(area(name).getByRole('radiogroup', { name: `Access to ${name}` })).getByRole('radio', { name: option })

describe('PermissionAreas', () => {
  it('reads the level of every area from its permissions', () => {
    show(<Harness initial={{ ...defaultUserPermissions, 'virtual-machines:view': true }} />)
    expect(level('Android devices', 'Standard')).toBeChecked()
    expect(level('Remote desktops', 'None')).toBeChecked()
    for (const radio of area('Virtual machines').getAllByRole('radio')) expect(radio).not.toBeChecked()
    expect(area('Virtual machines').getByText('Custom, 1 of 14: View')).toBeVisible()
  })

  it('sets a whole area by its level and leaves the others alone', () => {
    show(<Harness initial={{ 'virtual-machines:delete': false, 'api-tokens:manage': true }} />)
    expect(area('Virtual machines').getByText('Nothing granted · 1 denied')).toBeVisible()
    fireEvent.click(level('Virtual machines', 'View'))
    expect(payload()).toEqual({
      'api-tokens:manage': true,
      'virtual-machines:view': true,
      'virtual-machines:open-console': true
    })
    expect(area('Virtual machines').getByRole('button', { name: /unsaved change/ })).toBeVisible()
  })

  it('grants what a permission needs along with it and says so', () => {
    show(<Harness initial={{}} />)
    open('Virtual machines')
    const control = area('Virtual machines').getByRole('switch', { name: /^Control the console/ })
    expect(control).toHaveAccessibleDescription('Type and use the mouse in the console.')
    fireEvent.click(control)
    expect(payload()).toEqual({
      'virtual-machines:control-console': true,
      'virtual-machines:open-console': true,
      'virtual-machines:view': true
    })
    expect(screen.getByText('Also turned on: View and Open the console')).toHaveAttribute('role', 'status')
  })

  it('keeps a permission whose prerequisite is taken away and offers to bring it back', () => {
    show(<Harness initial={{ 'remote-desktops:view': true, 'remote-desktops:open': true }} />)
    open('Remote desktops')
    fireEvent.click(area('Remote desktops').getByRole('switch', { name: /^View/ }))
    expect(payload()).toEqual({ 'remote-desktops:open': true })
    expect(area('Remote desktops').getByText('No effect without View, unless another group grants it.')).toBeVisible()
    fireEvent.click(area('Remote desktops').getByRole('button', { name: 'Turn it on' }))
    expect(payload()).toEqual({ 'remote-desktops:open': true, 'remote-desktops:view': true })
  })

  it('denies a permission from its menu and takes the denial back', async () => {
    show(<Harness initial={{}} />)
    open('API tokens')
    const options = () => screen.getByRole('button', { name: 'More for Create API tokens' })
    fireEvent.click(options())
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Deny' }))
    expect(payload()).toEqual({ 'api-tokens:manage': false })
    expect(screen.getByText(/^Denied\. Members do not get it/)).toBeVisible()
    fireEvent.click(options())
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Stop denying' }))
    expect(payload()).toEqual({})
  })

  it('finds a permission by its text and opens its area', async () => {
    show(<Harness initial={{}} />)
    await filterGridByText('Redroid images')
    expect(screen.getAllByRole('region').map(region => region.getAttribute('aria-label'))).toEqual(['Android devices'])
    expect(screen.getAllByRole('switch')).toHaveLength(1)
    expect(screen.getByRole('switch', { name: /^Use Redroid images/ })).toBeVisible()
  })

  it('says that a feature is off and still lets its permissions be set', () => {
    const remote = { ...previewFeature('feature.remote-desktops', 'remote-desktops'), enabled: false, effective: false }
    show(<Harness initial={{}} />, { version: 1, features: [remote] } as unknown as FeatureFlagManifest)
    expect(area('Remote desktops').getByText('Feature is off')).toBeVisible()
    open('Remote desktops')
    expect(area('Remote desktops').getByText('This counts once Remote desktops is on.')).toBeVisible()
    expect(area('Remote desktops').getByRole('link', { name: 'Open Features' })).toHaveAttribute(
      'href',
      '/admin/system/features'
    )
    expect(level('Remote desktops', 'View')).toBeEnabled()
  })
})

const group = (id: string, permissions: PermissionMap): UserGroup => ({
  id,
  name: id,
  description: '',
  permissions,
  quotas: { maxOpenApps: null, maxSessionSeconds: null, maxMemoryMb: null, maxCpuCpus: null },
  createdAt: '',
  updatedAt: ''
})

describe('EffectivePermissions', () => {
  const groups = [
    group('Testers', { 'virtual-machines:start': true, 'virtual-machines:delete': true, 'remote-desktops:view': true }),
    group('Contractors', { 'virtual-machines:delete': false }),
    group('admins', {})
  ]
  const row = (name: string) =>
    within(screen.getAllByRole('listitem').find(item => within(item).queryByText(name, { exact: true }))!)

  it('shows what each permission comes to and which group decided it', () => {
    show(<EffectivePermissions access={resolveEffectiveAccess(groups, ['Testers', 'Contractors'])} />)
    expect(area('Remote desktops').getByText(/From Testers$/)).toBeVisible()
    open('Virtual machines')
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(row('Start').getByText('No effect')).toBeVisible()
    expect(row('Start').getByText('No effect without View.')).toBeVisible()
    expect(row('Delete').getByText('Denied')).toBeVisible()
    expect(row('Delete').getByText('Contractors denies it, Testers granted it.')).toBeVisible()
    expect(row('Restart').getByText('Not allowed')).toBeVisible()
    expect(row('Restart').getByText('No group grants it.')).toBeVisible()
  })

  it('has one statement for an administrator and one for a user without a group', async () => {
    const { rerender } = show(<EffectivePermissions access={resolveEffectiveAccess(groups, ['admins'])} />)
    expect(screen.getByText('Full access')).toBeVisible()
    rerender(
      <FeatureFlagsProvider>
        <EffectivePermissions access={resolveEffectiveAccess(groups, [])} />
      </FeatureFlagsProvider>
    )
    await waitFor(() => expect(screen.getByText('No access')).toBeVisible())
    expect(screen.queryByRole('region')).toBeNull()
  })
})
