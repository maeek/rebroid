import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { CastingSidecarServiceSection } from './casting-sidecar-service-section'
import type { ServiceHealth } from '@/shared/contracts/diagnostics'

const health: ServiceHealth = { ok: true, status: 'healthy', message: 'Ready' }

describe('display service restart', () => {
  it('restarts directly with no active sessions and explains when a missing service cannot be created', () => {
    const onRestart = vi.fn().mockResolvedValue(undefined)
    const props = { health, onRestart, busy: null, activeSessionCount: 0 }
    const { rerender } = render(<CastingSidecarServiceSection {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Restart display service' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onRestart).toHaveBeenCalledOnce()
    rerender(
      <CastingSidecarServiceSection
        {...props}
        activeSessionCount={null}
        health={{ ok: false, status: 'offline', message: 'Unavailable', details: { autoStart: false } }}
      />
    )
    expect(screen.getByRole('button', { name: 'Create display service' })).toBeDisabled()
    expect(screen.getByText(/Enable display service autostart/)).toBeVisible()
    rerender(
      <CastingSidecarServiceSection
        {...props}
        activeSessionCount={null}
        health={{ ok: false, status: 'unhealthy', message: 'Stopped', details: { containerStatus: 'exited' } }}
      />
    )
    expect(screen.getByRole('button', { name: 'Start display service' })).toBeEnabled()
  })

  it.each([
    [1, 'Ponowne uruchomienie rozłączy 1 aktywną sesję podglądu.'],
    [3, 'Ponowne uruchomienie rozłączy 3 aktywne sesje podglądu.'],
    [5, 'Ponowne uruchomienie rozłączy 5 aktywnych sesji podglądu.']
  ] as const)('states the impact of %s sessions with Polish plurals', (activeSessionCount, message) => {
    renderWithLocale(
      <CastingSidecarServiceSection
        health={health}
        busy={null}
        onRestart={vi.fn()}
        activeSessionCount={activeSessionCount}
      />,
      'pl'
    )
    expect(screen.getByText(message)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Uruchom ponownie usługę wyświetlania' })).toBeVisible()
  })
})
