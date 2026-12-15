import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppearanceSettings } from './general-settings-fields'

describe('Personal appearance settings', () => {
  it('keeps controls inert and hides the accent selection during loading', () => {
    const onChange = vi.fn()
    render(
      <AppearanceSettings
        accentColor='blue'
        onAccentColorChange={onChange}
        locale='en'
        onLocaleChange={onChange}
        loading
      />
    )
    expect(screen.getByRole('combobox', { name: 'Theme' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Viewer layout' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Language' })).toBeDisabled()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })
})
