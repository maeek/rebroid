import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { renderWithLocale } from '@/test/i18n'
import { ConsoleDefaultsFields } from './console-defaults-fields'

const Settings = () => {
  const [settings, setSettings] = useState(defaultOrchestratorUiSettings)
  return (
    <ConsoleDefaultsFields
      settings={settings}
      onSettingsChange={patch => setSettings(current => ({ ...current, ...patch }))}
    />
  )
}

describe('Console defaults fields', () => {
  it('preserves focus while changing the bitrate and keeps the helper text associated', () => {
    render(<Settings />)
    const bitrate = screen.getByRole('spinbutton', { name: 'Bitrate' })
    bitrate.focus()
    fireEvent.change(bitrate, { target: { value: '12' } })
    expect(bitrate).toHaveFocus()
    expect(bitrate).toHaveValue(12)
    expect(bitrate).toHaveAccessibleDescription(/Custom\. The preset uses 8 Mbps\./)
    expect(screen.getByRole('spinbutton', { name: 'List refresh interval' })).toHaveAccessibleDescription(
      'Refresh the Android device list this often when live updates are unavailable. seconds'
    )
  })

  it('sets the bitrate from the chosen preset and can return a custom bitrate to the preset', () => {
    render(<Settings />)
    const bitrate = screen.getByRole('spinbutton', { name: 'Bitrate' })
    fireEvent.click(screen.getByRole('radio', { name: 'Bandwidth saver' }))
    expect(screen.getByRole('radio', { name: 'Bandwidth saver' })).toBeChecked()
    expect(bitrate).toHaveValue(1.5)
    expect(bitrate).toHaveAccessibleDescription(/Set by the preset/)
    fireEvent.change(bitrate, { target: { value: '4' } })
    expect(bitrate).toHaveAccessibleDescription(/The preset uses 1.5 Mbps/)
    fireEvent.click(screen.getByRole('button', { name: 'Use preset bitrate' }))
    expect(bitrate).toHaveValue(1.5)
  })

  it('keeps section headings and descriptions visible during loading without enabling edits', () => {
    const onChange = vi.fn()
    render(
      <ConsoleDefaultsFields
        settings={defaultOrchestratorUiSettings}
        onSettingsChange={onChange}
        loading
      />
    )
    expect(screen.getByRole('region', { name: 'Stream quality' })).toBeVisible()
    expect(within(screen.getByRole('region', { name: 'Lists' })).getByText('List refresh interval')).toBeVisible()
    expect(
      screen.getByText('Refresh the Android device list this often when live updates are unavailable.')
    ).toBeVisible()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('spinbutton')).toBeNull()
    expect(screen.getByRole('button', { name: 'Restore defaults…' })).toBeDisabled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('describes a custom bitrate with the preset bitrate in Polish number format', () => {
    renderWithLocale(<Settings />, 'pl')
    const bitrate = screen.getByRole('spinbutton', { name: 'Przepływność' })
    fireEvent.click(screen.getByRole('radio', { name: 'Oszczędzanie transferu' }))
    fireEvent.change(bitrate, { target: { value: '4' } })
    expect(bitrate).toHaveAccessibleDescription(/Własna\. Ustawienie wstępne używa 1,5 Mb\/s\./)
  })
})
