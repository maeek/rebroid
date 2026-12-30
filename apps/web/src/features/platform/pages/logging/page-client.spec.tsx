import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { previewFeature } from '@/shared/testing/preview-features'
import { renderWithLocale } from '@/test/i18n'
import { LoggingPageClient } from './page-client'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'
import type { LogLevelSettings } from '@/shared/contracts/log-level'
import type { ServiceLogs } from '@rebroid/core/contracts/logging'

vi.mock('next/navigation', async () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/system/logs',
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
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

const page = (docker: Partial<FeatureFlagState> = {}) => (
  <FeatureFlagsProvider
    manifest={{ revision: 1, features: [{ ...previewFeature('feature.docker', 'docker'), ...docker }] }}
  >
    <LoggingPageClient source={{ value: { ok: true, data: settings } }} />
  </FeatureFlagsProvider>
)

const unread = (unavailable: ServiceLogs['unavailable']): ServiceLogs => ({
  collectedAt: new Date().toISOString(),
  sources: [],
  entries: [],
  unavailable
})

describe('Logs page', () => {
  beforeEach(() => {
    vi.mocked(getBff).mockResolvedValue(logs)
    vi.mocked(sendBff).mockResolvedValue({
      ...settings,
      services: settings.services.map(entry => (entry.service === 'web' ? { ...entry, level: 'debug' } : entry))
    })
  })

  it('points to the audit log and lists every service with its level control or a reason', async () => {
    render(page())
    expect(screen.getByRole('link', { name: 'Audit log' })).toHaveAttribute('href', '/admin/security/audit-log')
    expect(screen.getByRole('radiogroup', { name: 'Web console log level' })).toBeVisible()
    expect(screen.getByText('Services start at Warnings')).toBeVisible()
    expect(screen.getByRole('region', { name: 'Set at deployment' })).toHaveTextContent(/OCR.*Warnings/)
    expect(screen.queryByRole('radiogroup', { name: 'OCR log level' })).toBeNull()
    expect(await screen.findAllByText('Not deployed', { exact: false })).not.toHaveLength(0)
  })

  it('names services, levels and line counts in Polish', async () => {
    renderWithLocale(page(), 'pl')
    expect(screen.getByRole('radiogroup', { name: 'Poziom logowania: Konsola webowa' })).toBeVisible()
    expect(screen.getByText('Usługi startują z poziomem: Ostrzeżenia')).toBeVisible()
    expect(screen.getByText('Ostrzeżenia oraz konfiguracja przy pierwszym logowaniu.')).toBeVisible()
    expect(screen.getByRole('spinbutton', { name: /^Liczba wierszy do odczytu, maksymalnie 10\s000$/ })).toHaveValue(
      500
    )
    expect(screen.getByText('wierszy')).toBeInTheDocument()
    expect(await screen.findByText(/2 z 2 wpisów/)).toBeVisible()
  })

  it('says what the selected level adds for that service', () => {
    render(page())
    const display = screen.getByRole('radiogroup', { name: 'Display log level' })
    fireEvent.click(within(display).getByRole('radio', { name: 'Debug' }))

    expect(display).toHaveAccessibleDescription("Info, plus every API request and each stream's connection steps.")
  })

  it('saves only the services that changed', async () => {
    render(page())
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
    render(page())
    const list = await screen.findByRole('list', { name: 'Log entries' })
    const rows = within(list).getAllByRole('button')
    expect(rows[0]).toHaveTextContent('Device started')
    expect(rows[1]).toHaveTextContent('scrcpy exited')

    fireEvent.click(rows[1])
    expect(rows[1]).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'rebroid-display-sidecar' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/display'
    )
    expect(screen.getByText(/"deviceId"/)).toBeVisible()
  })

  it('filters entries by service and level', async () => {
    render(page())
    await screen.findByRole('list', { name: 'Log entries' })
    fireEvent.click(screen.getByRole('button', { name: 'Show Display entries' }))
    const list = screen.getByRole('list', { name: 'Log entries' })
    expect(within(list).getAllByRole('button')).toHaveLength(1)
    expect(within(list).getByRole('button')).toHaveTextContent('scrcpy exited')
  })

  it('reads the typed line count once it is applied, within the read limit', async () => {
    render(page())
    await screen.findByRole('list', { name: 'Log entries' })
    const lines = screen.getByRole('spinbutton', { name: 'Lines to read, up to 10,000' })
    fireEvent.change(lines, { target: { value: '2500' } })
    expect(getBff).not.toHaveBeenLastCalledWith(expect.stringContaining('tail=2500'), expect.anything())
    fireEvent.keyDown(lines, { key: 'Enter' })
    await waitFor(() =>
      expect(getBff).toHaveBeenLastCalledWith(expect.stringContaining('tail=2500'), expect.anything())
    )

    fireEvent.change(lines, { target: { value: '50000' } })
    fireEvent.blur(lines)
    expect(lines).toHaveValue(10_000)
    await waitFor(() =>
      expect(getBff).toHaveBeenLastCalledWith(expect.stringContaining('tail=10000'), expect.anything())
    )
  })

  it('draws only the rows in view of a long log', async () => {
    // jsdom lays nothing out: give the list a viewport and each row a height.
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
    const rect = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(33)
    onTestFinished(() => {
      height.mockRestore()
      rect.mockRestore()
    })
    vi.mocked(getBff).mockResolvedValue({
      ...logs,
      entries: Array.from({ length: 2_000 }, (_, index) => ({
        containerId: 'app',
        stream: 'stdout' as const,
        timestamp: new Date(Date.UTC(2026, 11, 15, 0, 0, index)).toISOString(),
        text: `{"level":30,"service":"orchestrator","msg":"line ${index}"}`
      }))
    })
    render(page())
    const list = await screen.findByRole('list', { name: 'Log entries' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows.length).toBeLessThan(100)
    expect(rows[0]).toHaveTextContent('line 1999')
    expect(rows[0]).toHaveAttribute('aria-setsize', '2000')
    expect(await screen.findByText(/2,000 of 2,000 entries/)).toBeVisible()
  })

  it('shows the same lines as text, oldest first, ready to copy or download', async () => {
    render(page())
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

  it('reads the entries while only the levels wait', async () => {
    render(
      <FeatureFlagsProvider>
        <LoggingPageClient />
      </FeatureFlagsProvider>
    )
    expect(screen.getByRole('region', { name: 'Log levels' })).toBeVisible()
    expect(within(screen.getByRole('region', { name: 'Log levels' })).queryByRole('radio')).toBeNull()
    expect(await screen.findByText('Device started')).toBeVisible()
  })

  it('says that the engine does not answer instead of showing an empty log', async () => {
    vi.mocked(getBff).mockResolvedValue(unread('container_engine_unavailable'))
    render(page())
    expect(await screen.findByText('Container engine unavailable')).toBeVisible()
    expect(screen.queryByText('No logs to show.')).toBeNull()
    expect(screen.queryByText('Not deployed', { exact: false })).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.getByRole('radiogroup', { name: 'Web console log level' })).toBeVisible()

    vi.mocked(getBff).mockResolvedValue(logs)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh entries' }))
    expect(await screen.findByRole('list', { name: 'Log entries' })).toBeVisible()
    expect(screen.queryByText('Container engine unavailable')).toBeNull()
  })

  it('keeps the entries read before while the engine is silent', async () => {
    render(page())
    await screen.findByRole('list', { name: 'Log entries' })
    vi.mocked(getBff).mockResolvedValue(unread('container_engine_unavailable'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh entries' }))
    expect(await screen.findByText(/Showing the entries read before/)).toBeVisible()
    expect(within(screen.getByRole('list', { name: 'Log entries' })).getAllByRole('button')).toHaveLength(2)
  })

  it('has no entries, and reads none, where Docker was turned off and there is no engine', async () => {
    render(page({ enabled: false, supported: false, effective: false }))
    await act(() => Promise.resolve())
    expect(getBff).not.toHaveBeenCalled()
    expect(screen.getByRole('radiogroup', { name: 'Web console log level' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Entries' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Show .* entries$/ })).toBeNull()
    expect(screen.queryByText(/container engine/i)).toBeNull()
  })
})
