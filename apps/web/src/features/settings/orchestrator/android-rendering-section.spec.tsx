import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { AndroidRenderingSection } from './android-rendering-section'
import type { AndroidRenderingSettings } from '@rebroid/core/android/redroid-runtime'

const software: AndroidRenderingSettings = { mode: 'software', renderDevice: null }
const host: AndroidRenderingSettings = { mode: 'host', renderDevice: '/dev/dri/renderD128' }

const renderSection = (appliedSettings: (AndroidRenderingSettings | null)[]) =>
  renderWithLocale(
    <AndroidRenderingSection
      settings={software}
      savedSettings={software}
      appliedSettings={appliedSettings}
      loading={false}
      disabled={false}
      onChange={vi.fn()}
    />,
    'pl'
  )

describe('runtime settings in Polish', () => {
  it('counts runtimes with Polish plural forms', () => {
    renderSection([host, host, host, host, host, null, null])

    expect(screen.getByText('5 środowisk wymaga ponownego uruchomienia')).toBeVisible()
    expect(screen.getByText('2 środowiska bez zapisanego trybu')).toBeVisible()
  })
})
