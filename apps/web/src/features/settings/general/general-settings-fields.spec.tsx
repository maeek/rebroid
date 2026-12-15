import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ViewerPlacementProvider } from '@/shared/model/settings/viewer-placement-context'
import { renderWithLocale } from '@/test/i18n'
import { AppearanceSettings, LanguageSettings, ViewerSettings } from './general-settings-fields'

describe('Personal appearance settings', () => {
  it('keeps controls inert and hides every choice during loading', () => {
    const onChange = vi.fn()
    render(
      <>
        <AppearanceSettings
          accentColor='blue'
          onAccentColorChange={onChange}
          loading
        />
        <ViewerSettings loading />
        <LanguageSettings
          locale='en'
          onLocaleChange={onChange}
          disabled
        />
      </>
    )
    expect(screen.queryByRole('radiogroup', { name: 'Theme' })).toBeNull()
    expect(screen.queryByRole('radiogroup', { name: 'Viewer layout' })).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getByRole('combobox', { name: 'Language' })).toBeDisabled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('offers each theme as a card that names itself and explains where it applies', () => {
    render(
      <AppearanceSettings
        accentColor='green'
        onAccentColorChange={vi.fn()}
      />
    )
    const themes = screen.getByRole('radiogroup', { name: 'Theme' })
    expect(themes).toHaveAccessibleDescription('Applies immediately in this browser.')
    for (const name of ['Light', 'Dark', 'OLED', 'System'])
      expect(screen.getByRole('radio', { name })).toBeInTheDocument()
  })

  it('moves the viewer when another layout card is chosen', () => {
    render(
      <ViewerPlacementProvider initialPlacement='right'>
        <ViewerSettings />
      </ViewerPlacementProvider>
    )
    expect(screen.getByRole('radio', { name: 'Viewer on the right' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'Viewer on top' }))
    expect(screen.getByRole('radio', { name: 'Viewer on top' })).toBeChecked()
    expect(screen.getByText('On narrow screens it sits above the page content.')).toBeVisible()
  })

  it('labels the appearance controls and accent colors in Polish', () => {
    renderWithLocale(
      <>
        <AppearanceSettings
          accentColor='green'
          onAccentColorChange={vi.fn()}
        />
        <ViewerSettings />
      </>,
      'pl'
    )
    expect(screen.getByRole('heading', { name: 'Wygląd' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Motyw' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Jasny' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Układ podglądu' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Kolor akcentu' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Zielony' })).toBeChecked()
  })
})
