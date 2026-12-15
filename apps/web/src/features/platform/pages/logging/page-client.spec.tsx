import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { renderWithLocale } from '@/test/i18n'
import { LoggingPageClient } from './page-client'
import type { LogLevelSettings } from '@/shared/contracts/log-level'
import type { ServiceLogs } from '@/shared/contracts/service-logs'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/platform/logging'
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn(), getBff: vi.fn() }))

const settings: LogLevelSettings = {
  startupLevel: 'warn',
  services: [
    { service: 'orchestrator', level: 'info' },
    { service: 'web', level: 'info' },
    { service: 'display-sidecar', level: 'info' },
    { service: 'external-adb', level: 'info' }
  ]
}

const logs: ServiceLogs = {
  collectedAt: new Date().toISOString(),
  sources: [
    { component: 'rebroid', containerId: 'app', containerName: 'deploy-rebroid-1', state: 'running', available: true },
    {
      component: 'display-sidecar',
      containerId: 'display',
      containerName: 'rebroid-display-sidecar',
      state: 'running',
      available: true
    }
  ],
  entries: [
    {
      containerId: 'display',
      stream: 'stderr',
      timestamp: new Date().toISOString(),
      text: '{"level":50,"service":"display-sidecar","msg":"scrcpy exited","deviceId":"d1"}'
    },
    {
      containerId: 'app',
      stream: 'stdout',
      timestamp: new Date().toISOString(),
      text: '{"level":30,"service":"orchestrator","msg":"Device started","context":"Devices"}'
    }
  ]
}

describe('Service logs page', () => {
  beforeEach(() => {
    vi.mocked(getBff).mockResolvedValue(logs)
    vi.mocked(sendBff).mockResolvedValue({
      ...settings,
      services: settings.services.map(entry => (entry.service === 'web' ? { ...entry, level: 'debug' } : entry))
    })
  })

  it('points to the audit log and lists every service with its level control or a reason', async () => {
    render(<LoggingPageClient initialSettings={settings} />)
    expect(screen.getByRole('link', { name: 'Audit log' })).toHaveAttribute('href', '/security/audit-log')
    expect(screen.getByRole('radiogroup', { name: 'Web console log level' })).toBeVisible()
    expect(screen.getByText('Services start at Warnings')).toBeVisible()
    expect(screen.getByRole('region', { name: 'Set at deployment' })).toHaveTextContent(/OCR.*Warnings/)
    expect(screen.queryByRole('radiogroup', { name: 'OCR log level' })).toBeNull()
    expect(await screen.findAllByText('Not deployed', { exact: false })).not.toHaveLength(0)
  })

  it('names services, levels and line counts in Polish', async () => {
    renderWithLocale(<LoggingPageClient initialSettings={settings} />, 'pl')
    expect(screen.getByRole('radiogroup', { name: 'Poziom logowania: Konsola webowa' })).toBeVisible()
    expect(screen.getByText('Usługi startują z poziomem: Ostrzeżenia')).toBeVisible()
    expect(screen.getByText('Ostrzeżenia oraz konfiguracja przy pierwszym logowaniu.')).toBeVisible()
    expect(screen.getByRole('combobox', { name: 'Liczba wierszy' })).toHaveTextContent('500 wierszy')
    expect(await screen.findByText(/2 z 2 wpisów/)).toBeVisible()
  })

  it('says what the selected level adds for that service', () => {
    render(<LoggingPageClient initialSettings={settings} />)
    const display = screen.getByRole('radiogroup', { name: 'Display log level' })
    fireEvent.click(within(display).getByRole('radio', { name: 'Debug' }))

    expect(display).toHaveAccessibleDescription("Info, plus every API request and each stream's connection steps.")
  })

  it('saves only the services that changed', async () => {
    render(<LoggingPageClient initialSettings={settings} />)
    const web = screen.getByRole('radiogroup', { name: 'Web console log level' })
    fireEvent.click(within(web).getByRole('radio', { name: 'Debug' }))
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }))

    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledWith(
        '/api/bff/platform/logging',
        { services: [{ service: 'web', level: 'debug' }] },
        'PATCH'
      )
    )
  })

  it('lists entries newest first and expands one into its fields', async () => {
    render(<LoggingPageClient initialSettings={settings} />)
    const list = await screen.findByRole('list', { name: 'Log entries' })
    const rows = within(list).getAllByRole('button')
    expect(rows[0]).toHaveTextContent('Device started')
    expect(rows[1]).toHaveTextContent('scrcpy exited')

    fireEvent.click(rows[1])
    expect(rows[1]).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'rebroid-display-sidecar' })).toHaveAttribute(
      'href',
      '/runtime/containers/display'
    )
    expect(screen.getByText(/"deviceId"/)).toBeVisible()
  })

  it('filters entries by service and level', async () => {
    render(<LoggingPageClient initialSettings={settings} />)
    await screen.findByRole('list', { name: 'Log entries' })
    fireEvent.click(screen.getByRole('button', { name: 'Show Display entries' }))
    const list = screen.getByRole('list', { name: 'Log entries' })
    expect(within(list).getAllByRole('button')).toHaveLength(1)
    expect(within(list).getByRole('button')).toHaveTextContent('scrcpy exited')
  })

  it('shows the same lines as text, oldest first, ready to copy or download', async () => {
    render(<LoggingPageClient initialSettings={settings} />)
    await screen.findByRole('list', { name: 'Log entries' })
    expect(screen.getByRole('button', { name: 'Download entries' })).toBeEnabled()
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Log view' })).getByRole('radio', { name: 'Text' }))
    expect(screen.queryByRole('list', { name: 'Log entries' })).toBeNull()
    const output = await screen.findByLabelText('Log output')
    expect(output.textContent?.indexOf('scrcpy exited')).toBeLessThan(
      output.textContent?.indexOf('Device started') ?? 0
    )
    expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled()
  })

  it('keeps the controls read-only and reads no logs while loading', () => {
    render(
      <LoggingPageClient
        initialSettings={{ startupLevel: 'info', services: [] }}
        loading
      />
    )
    expect(screen.getByRole('region', { name: 'Log levels' })).toBeVisible()
    expect(within(screen.getByRole('region', { name: 'Log levels' })).queryByRole('radio')).toBeNull()
    expect(getBff).not.toHaveBeenCalled()
  })
})
