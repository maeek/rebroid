import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { ProviderBillingIssueNotice } from './ai-providers/provider-billing-issue'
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

  it('reports matching runtimes in Polish', () => {
    renderSection([software, software])

    expect(screen.getByText('Wszystkie 2 środowiska są zgodne')).toBeVisible()
  })

  it('shows the billing rejection time in the active language', () => {
    renderWithLocale(
      <ProviderBillingIssueNotice
        issue={{ code: 'credit_balance_exhausted', observedAt: '2026-11-12T12:00:00.000Z' }}
      />,
      'pl'
    )

    expect(screen.getByRole('alert')).toHaveTextContent('OpenAI odrzuciło żądanie modelu 12 lis 2026, 12:00:00.')
  })
})
