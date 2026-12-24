import { render, renderHook, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { PlatformHealthProvider, usePlatformHealth } from './platform-health-context'
import { ProtectedNavigation } from './protected-navigation'
import type { OrchestratorHealth, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

const navigation = vi.hoisted(() => ({ pathname: '/machines' }))
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname
}))
vi.mock('@/hooks/use-polling-query', () => ({ usePollingQuery: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn(() => false) }))

const healthy = { ok: true, status: 'healthy', message: 'Ready' } satisfies ServiceHealth
const summary: OrchestratorHealth = {
  ok: false,
  docker: true,
  runtime: false,
  display: true,
  firewall: false,
  ocr: true,
  services: {
    orchestrator: healthy,
    docker: healthy,
    runtime: { ok: false, status: 'unhealthy', message: 'Privileged apps unavailable' },
    display: healthy,
    firewall: { ok: false, status: 'offline', message: 'Firewall could not be reached' },
    ocr: healthy
  }
}

const feature = (key: FeatureFlagState['key'], enabled: boolean): FeatureFlagState => ({
  key,
  owner: 'automations',
  description: 'Optional service',
  control: 'runtime',
  mutable: true,
  enabled,
  supported: true,
  support: { status: 'available', message: '' },
  effective: enabled,
  syncStatus: 'applied',
  syncErrorCode: null,
  disablePolicy: 'block_new',
  lifecycle: 'permanent',
  removalCondition: null,
  revision: 1,
  dependencies: [],
  conflicts: []
})

const sidebar = (optionalServicesEnabled = true, canManage = true, externalDevicesEnabled = false) => (
  <FeatureFlagsProvider
    manifest={{
      revision: 1,
      features: [
        feature('feature.docker', true),
        feature('feature.android', true),
        feature('feature.ocr', optionalServicesEnabled),
        feature('feature.firewall', optionalServicesEnabled),
        feature('feature.workflows', optionalServicesEnabled),
        feature('feature.external-devices', externalDevicesEnabled)
      ]
    }}
  >
    <PlatformHealthProvider polling>
      <ProtectedNavigation
        variant='sidebar'
        initialUser={{
          name: 'Admin',
          avatarDataUrl: null,
          isPlatformAdmin: true,
          permittedKinds: canManage ? ['android', 'external'] : [],
          canManageWorkflows: canManage
        }}
      />
    </PlatformHealthProvider>
  </FeatureFlagsProvider>
)

const mockPoll = (data?: OrchestratorHealth, error?: Error, mutate = vi.fn()) =>
  vi.mocked(usePollingQuery).mockImplementation(key => ({
    data: key === 'orchestrator:health' ? data : undefined,
    error: key === 'orchestrator:health' ? error : undefined,
    dataUpdatedAt: 0,
    isLoading: false,
    isValidating: false,
    replaceData: vi.fn(),
    mutate
  }))

describe('health of a navigation entry', () => {
  const statusOf = (id: string) =>
    renderHook(() => usePlatformHealth(), {
      wrapper: ({ children }) => <PlatformHealthProvider polling>{children}</PlatformHealthProvider>
    }).result.current(id)
  const withServices = (services: Record<string, ServiceHealth | Record<string, ServiceHealth>>) =>
    mockPoll({ ...summary, services: { ...summary.services, ...services } })
  const unhealthy = { ok: false, status: 'unhealthy', message: 'Connecting' } satisfies ServiceHealth
  const offline = { ok: false, status: 'offline', message: 'The host is unreachable.' } satisfies ServiceHealth
  const disabled = { ok: true, status: 'disabled', message: 'Disabled' } satisfies ServiceHealth

  it('reads a contributed service by its key', () => {
    withServices({ relay: offline, printer: healthy })
    expect(statusOf('relay')).toMatchObject({ label: 'Offline', tone: 'danger', description: offline.message })
    expect(statusOf('printer')).toBeUndefined()
  })
  it('shows the worst of the entries that a backend reports under its key', () => {
    withServices({ hosts: { one: healthy, two: unhealthy, three: offline } })
    expect(statusOf('hosts')).toMatchObject({ label: 'Offline', description: offline.message })
    withServices({ hosts: { one: healthy, two: unhealthy } })
    expect(statusOf('hosts')).toMatchObject({ label: 'Unhealthy', description: unhealthy.message })
    withServices({ hosts: { one: healthy, two: disabled } })
    expect(statusOf('hosts')).toBeUndefined()
    withServices({ hosts: {} })
    expect(statusOf('hosts')).toBeUndefined()
  })
  it('shows nothing for a key missing from the answer, but says when there is no answer', () => {
    mockPoll(summary)
    expect(statusOf('relay')).toBeUndefined()
    mockPoll()
    expect(statusOf('relay')).toMatchObject({ label: 'Checking' })
    mockPoll(summary, new Error('Unavailable'))
    expect(statusOf('relay')).toMatchObject({ label: 'Unknown' })
  })
})

describe('platform health navigation', () => {
  beforeEach(() => {
    navigation.pathname = '/machines'
  })

  it('shows one global status and links to the affected service within Administration', async () => {
    mockPoll()
    vi.mocked(getBff).mockResolvedValue(summary)
    const { rerender } = render(sidebar())
    expect(screen.getByRole('button', { name: 'Expand System menu' })).toHaveAccessibleDescription('Checking')
    const request = vi.mocked(usePollingQuery).mock.calls.find(([key]) => key === 'orchestrator:health')![1]
    const { signal } = new AbortController()
    await expect(request({ signal })).resolves.toBe(summary)
    expect(getBff).toHaveBeenCalledWith('/api/bff/platform/health', signal)
    mockPoll(summary)
    rerender(sidebar())
    expect(screen.getByRole('button', { name: 'Expand System menu' })).toHaveAccessibleDescription('Degraded')
    expect(screen.queryByRole('link', { name: 'Firewall' })).toBeNull()
    navigation.pathname = '/admin/networking/firewall'
    rerender(sidebar())
    const firewall = screen.getByRole('link', { name: 'Firewall' })
    expect(within(firewall).getByText('Offline')).toBeVisible()
    expect(firewall).toHaveAttribute('aria-current', 'page')
    mockPoll({ ...summary, services: { ...summary.services, firewall: healthy } })
    rerender(sidebar())
    expect(firewall).not.toHaveAccessibleDescription()
  })
  it('marks neither Docker nor the system while Android is off and its checks did not run', () => {
    navigation.pathname = '/admin/docker'
    const off = { ok: false, status: 'disabled', message: 'Not checked while Android is off.' } satisfies ServiceHealth
    mockPoll({
      ...summary,
      ok: true,
      services: { ...summary.services, runtime: off, display: off, firewall: healthy }
    })
    render(sidebar())
    expect(screen.getByRole('link', { name: 'Docker' })).not.toHaveAccessibleDescription()
    expect(screen.getByRole('button', { name: 'Expand System menu' })).not.toHaveAccessibleDescription()
  })
  it('reads every 30 seconds, and at once when the stream drops or is live again', () => {
    const mutate = vi.fn()
    mockPoll(summary, undefined, mutate)
    vi.mocked(useStreamLive).mockReturnValue(true)
    const { rerender } = render(sidebar())
    const [, , options] = vi.mocked(usePollingQuery).mock.calls.findLast(([key]) => key === 'orchestrator:health')!
    expect(options?.intervalMs).toBe(30_000)
    rerender(sidebar())
    expect(mutate).not.toHaveBeenCalled()

    for (const [reads, live] of [false, true].entries()) {
      vi.mocked(useStreamLive).mockReturnValue(live)
      rerender(sidebar())
      expect(mutate).toHaveBeenCalledTimes(reads + 1)
      expect(mutate).toHaveBeenLastCalledWith({ restart: true })
    }
  })
  it('distinguishes an unavailable check and hides disabled service links', () => {
    navigation.pathname = '/admin/system/health'
    mockPoll(summary, new Error('Unavailable'))
    render(sidebar(false))
    expect(screen.getByRole('link', { name: 'Health' })).toHaveAccessibleDescription('Unknown')
    expect(screen.getByRole('button', { name: 'Collapse System menu' })).not.toHaveAccessibleDescription()
    expect(screen.queryByRole('link', { name: 'Firewall' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Docker' })).toHaveAccessibleDescription('Unknown')
  })
})
