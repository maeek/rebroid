import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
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
  it('labels the appearance controls and accent colors in Polish', () => {
    renderWithLocale(
      <AppearanceSettings
        accentColor='green'
        onAccentColorChange={vi.fn()}
        locale='pl'
        onLocaleChange={vi.fn()}
      />,
      'pl'
    )
    expect(screen.getByRole('heading', { name: 'Wygląd' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Motyw' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Układ podglądu' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Kolor akcentu' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Zielony' })).toBeChecked()
  })
})
