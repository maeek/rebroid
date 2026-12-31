import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { defaultAccountPolicy, type AccountPolicy } from '@/shared/model/settings/account-policy'
import { AccountPolicyFields } from './account-policy-fields'

const initialPolicy: AccountPolicy = { ...defaultAccountPolicy, passwordMinimumLength: 8, defaultLocale: 'en' }

const Fields = ({ dirty = false }: { dirty?: boolean }) => {
  const [policy, setPolicy] = useState(initialPolicy)
  return (
    <AccountPolicyFields
      policy={policy}
      groups={[]}
      dirty={dirty}
      onPolicyChange={patch => setPolicy(current => ({ ...current, ...patch }))}
      onSignOutEveryone={vi.fn()}
      onRestore={vi.fn()}
    />
  )
}

describe('Account policy fields', () => {
  it('blocks signing everyone out while edits are unsaved, but keeps restoring defaults available', () => {
    render(<Fields dirty />)
    expect(screen.getByRole('button', { name: 'Sign out everyone' })).toBeDisabled()
    expect(screen.getByText('Save or discard your changes first.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Restore defaults' })).toBeEnabled()
  })
})
