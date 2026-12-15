import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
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
  it('shows a lifted limit as words instead of 0', () => {
    render(<Fields />)
    const sessions = screen.getByRole('spinbutton', { name: 'Sessions per user' })
    expect(sessions).toHaveValue(null)
    expect(sessions).toHaveAttribute('placeholder', 'Unlimited')
    fireEvent.change(sessions, { target: { value: '3' } })
    expect(sessions).toHaveValue(3)
    fireEvent.change(sessions, { target: { value: '' } })
    expect(sessions).toHaveAttribute('placeholder', 'Unlimited')

    const length = screen.getByRole('spinbutton', { name: 'Minimum length' })
    fireEvent.change(length, { target: { value: '' } })
    expect(length).toHaveAttribute('placeholder', 'No minimum')
  })

  it('shows the grace period only while MFA is required', () => {
    render(<Fields />)
    expect(screen.queryByRole('spinbutton', { name: 'Setup grace period' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Everyone' }))
    expect(screen.getByRole('spinbutton', { name: 'Setup grace period' })).toHaveValue(7)
  })

  it('sets the language new accounts start in', () => {
    render(<Fields />)
    const language = screen.getByRole('combobox', { name: 'Default language' })
    expect(language).toHaveTextContent('English')
    expect(language).toHaveAccessibleDescription(/Existing accounts keep their language/)
    fireEvent.click(language)
    const polish = screen.getByRole('option', { name: 'Polski' })
    fireEvent.pointerDown(polish, { pointerType: 'mouse' })
    fireEvent.click(polish)
    expect(language).toHaveTextContent('Polski')
  })

  it('blocks signing everyone out while edits are unsaved, but keeps restoring defaults available', () => {
    render(<Fields dirty />)
    expect(screen.getByRole('button', { name: 'Sign out everyone…' })).toBeDisabled()
    expect(screen.getByText('Save or discard your changes first.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Restore defaults…' })).toBeEnabled()
  })
})
