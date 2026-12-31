import { act, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { previewFeature } from '@/shared/testing/preview-features'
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

describe('Logs page', () => {
  beforeEach(() => {
    vi.mocked(getBff).mockResolvedValue(logs)
    vi.mocked(sendBff).mockResolvedValue({
      ...settings,
      services: settings.services.map(entry => (entry.service === 'web' ? { ...entry, level: 'debug' } : entry))
    })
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
