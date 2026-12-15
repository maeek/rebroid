import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ServiceHealthNotice } from '@/shared/ui/platform/service-health-notice'
import { renderWithLocale } from '@/test/i18n'

describe('ServiceHealthNotice', () => {
  it.each([
    ['healthy', 'Healthy', 'success', 'status'],
    ['offline', 'Offline', 'danger', 'alert'],
    ['disabled', 'Disabled', 'info', 'status']
  ] as const)('renders %s health in the shared notice', (status, label, tone, role) => {
    render(<ServiceHealthNotice health={{ status, ok: status === 'healthy', message: 'Firewall agent health.' }} />)

    const notice = screen.getByRole(role)
    expect(notice).toHaveAttribute('data-tone', tone)
    expect(notice).toHaveTextContent(label)
    expect(notice).toHaveTextContent('Firewall agent health.')
  })

  it('names the health state in the active language and keeps the service message as sent', () => {
    renderWithLocale(
      <ServiceHealthNotice health={{ status: 'disabled', ok: false, message: 'Firewall agent health.' }} />,
      'pl'
    )
    expect(screen.getByRole('status')).toHaveTextContent('Wyłączone')
    expect(screen.getByRole('status')).toHaveTextContent('Firewall agent health.')
  })

  it('explains an unchecked service in the active language', () => {
    renderWithLocale(<ServiceHealthNotice />, 'pl')
    expect(screen.getByRole('status')).toHaveTextContent('Nieznany')
    expect(screen.getByRole('status')).toHaveTextContent('Nie udało się sprawdzić stanu usługi.')
  })
})
