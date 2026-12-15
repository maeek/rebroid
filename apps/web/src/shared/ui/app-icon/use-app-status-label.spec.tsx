import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { useRecentAppStatusLabel } from './use-app-status-label'
import type { RecentApp } from '@/shared/contracts/recent-app'

const Status = ({ app }: { app: Pick<RecentApp, 'status' | 'statusKey' | 'statusLabel' | 'external'> }) => {
  const label = useRecentAppStatusLabel()
  return <span>{label(app)}</span>
}

describe('useRecentAppStatusLabel', () => {
  it('translates a known app state by its id', () => {
    renderWithLocale(
      <Status app={{ status: 'provisioning', statusKey: 'android_booting', statusLabel: 'Booting Android' }} />,
      'pl'
    )
    expect(screen.getByText('Uruchamianie Androida')).toBeInTheDocument()
  })

  it('shows the label from the server for a state without a translation', () => {
    renderWithLocale(
      <Status app={{ status: 'provisioning', statusKey: 'warming_up', statusLabel: 'Warming up' }} />,
      'pl'
    )
    expect(screen.getByText('Warming up')).toBeInTheDocument()
  })

  it('names an external device by its connection state', () => {
    renderWithLocale(
      <Status app={{ statusLabel: 'Offline', external: { state: 'awaiting_verification', transport: 'usb' } }} />,
      'pl'
    )
    expect(screen.getByText('Oczekiwanie na weryfikację')).toBeInTheDocument()
  })

  it('keeps English labels in English', () => {
    render(<Status app={{ status: 'running', statusKey: 'stopping', statusLabel: 'Stopping' }} />)
    expect(screen.getByText('Stopping')).toBeInTheDocument()
  })
})
