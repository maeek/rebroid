import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { PlatformHealthProvider } from './platform-health-context'
import { ProtectedNavigation } from './protected-navigation'
import type { OrchestratorHealth, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

const navigation = vi.hoisted(() => ({ pathname: '/devices' }))
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname
}))
vi.mock('@/hooks/use-polling-query', () => ({ usePollingQuery: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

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
  effective: enabled,
  syncStatus: 'applied',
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
          canCreateApp: canManage,
          canManageWorkflows: canManage,
          canEnrollExternalDevices: canManage
        }}
        recentAppsQuery={{ data: [], isLoading: false, mutate: vi.fn() }}
      />
    </PlatformHealthProvider>
  </FeatureFlagsProvider>
)

const mockPoll = (data?: OrchestratorHealth, error?: Error) =>
  vi.mocked(usePollingQuery).mockImplementation(key => ({
    data: key === 'orchestrator:health' ? data : undefined,
    error: key === 'orchestrator:health' ? error : undefined,
    isLoading: false,
    isValidating: false,
    replaceData: vi.fn(),
    mutate: vi.fn()
  }))

describe('platform health navigation', () => {
  beforeEach(() => {
    navigation.pathname = '/apps'
  })

  it('hides app and workflow creation shortcuts from users without permission', () => {
    mockPoll()
    render(sidebar(true, false))
    expect(screen.getByRole('link', { name: inventoryLabels.managedLink })).toBeVisible()
    expect(screen.queryByRole('link', { name: inventoryLabels.enroll })).toBeNull()
    expect(screen.queryByRole('link', { name: inventoryLabels.create })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Workflows' })).toBeNull()
  })

  it('highlights Devices independently of Apps', () => {
    mockPoll()
    navigation.pathname = '/devices'
    render(sidebar(false, true, true))
    if (process.env.NEXT_PUBLIC_DEVICE_NAVIGATION === 'unified') {
      expect(screen.getAllByRole('heading', { name: 'Devices' })).toHaveLength(1)
      expect(screen.queryByRole('heading', { name: 'External devices' })).toBeNull()
      expect(screen.getByRole('link', { name: 'Managed' })).toHaveAttribute('href', '/apps')
      expect(screen.getByRole('link', { name: 'External' })).toHaveAttribute('href', '/devices')
    } else {
      expect(screen.getByRole('heading', { name: 'Managed apps' })).toBeVisible()
      expect(screen.getByRole('heading', { name: 'External devices' })).toBeVisible()
    }
    expect(screen.getByRole('link', { name: inventoryLabels.externalLink })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: inventoryLabels.managedLink })).not.toHaveAttribute('aria-current')
  })

  it('removes Devices and External ADB for an administrator when the feature turns off', () => {
    mockPoll()
    navigation.pathname = '/devices'
    const { rerender } = render(sidebar(true, true, true))
    expect(screen.getByRole('link', { name: inventoryLabels.externalLink })).toBeVisible()
    expect(screen.getByRole('link', { name: inventoryLabels.enroll })).toBeVisible()
    expect(screen.getByRole('link', { name: 'External ADB' })).toHaveAttribute('href', '/platform/external-adb')

    rerender(sidebar(true, true, false))
    expect(screen.queryByRole('heading', { name: inventoryLabels.external })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: inventoryLabels.externalLink })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: inventoryLabels.enroll })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'External ADB' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: inventoryLabels.managedLink })).toBeVisible()
  })

  it('places each automation creation shortcut on its destination row', () => {
    mockPoll()
    render(sidebar())

    const rows = screen.getAllByRole('listitem')
    const workflows = rows.find(row => within(row).queryByRole('link', { name: 'Workflows' }))!
    const triggers = rows.find(row => within(row).queryByRole('link', { name: 'Schedules' }))!
    expect(within(workflows).getByRole('link', { name: 'Create workflow' })).toHaveAttribute(
      'href',
      '/automations/create'
    )
    expect(within(triggers).getByRole('link', { name: 'Create schedule' })).toHaveAttribute(
      'href',
      '/automations/triggers?create=1'
    )
    expect(screen.getAllByRole('link', { name: 'Create workflow' })).toHaveLength(1)
  })

  it('polls one summary and shows separate statuses on the service links', async () => {
    mockPoll()
    vi.mocked(getBff).mockResolvedValue(summary)
    const { rerender } = render(sidebar())
    expect(screen.getByRole('link', { name: 'Services' })).toHaveAccessibleDescription('Checking')

    expect(usePollingQuery).toHaveBeenCalledWith('orchestrator:health', expect.any(Function), {
      enabled: true,
      intervalMs: 10_000
    })
    const pollHealth = vi.mocked(usePollingQuery).mock.calls.find(([key]) => key === 'orchestrator:health')?.[1]
    const { signal } = new AbortController()
    await expect(pollHealth?.({ signal })).resolves.toBe(summary)
    expect(getBff).toHaveBeenCalledWith('/api/bff/platform/health', signal)

    mockPoll(summary)
    rerender(sidebar())
    expect(screen.getByRole('link', { name: 'Services' })).toHaveAccessibleDescription('Degraded')
    expect(screen.queryByText('Healthy')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Casting' })).not.toHaveAccessibleDescription()
    expect(screen.getByRole('link', { name: 'Firewall' })).toHaveAccessibleDescription('Offline')
    expect(screen.getByRole('link', { name: 'Docker' })).toHaveAccessibleDescription('Degraded')
    expect(screen.getByRole('link', { name: 'OCR perception' })).not.toHaveAccessibleDescription()
    expect(screen.getByRole('link', { name: 'Containers' })).not.toHaveAccessibleDescription()
  })

  it('clears the service warning after recovery', () => {
    mockPoll(summary)
    const { rerender } = render(sidebar())
    const firewall = screen.getByRole('link', { name: 'Firewall' })
    expect(within(firewall).getByText('Offline')).toBeVisible()

    mockPoll({ ...summary, services: { ...summary.services, firewall: healthy } })
    rerender(sidebar())
    expect(firewall).not.toHaveAccessibleDescription()
    expect(within(firewall).queryByText('Offline')).toBeNull()
  })

  it('shows unknown service health when the summary request fails and hides optional services that are disabled', () => {
    mockPoll(summary, new Error('Orchestrator unavailable'))
    render(sidebar(false))

    expect(screen.getByRole('link', { name: 'Services' })).toHaveAccessibleDescription('Offline')
    expect(screen.getByRole('link', { name: 'Docker' })).toHaveAccessibleDescription('Unknown')
    expect(screen.getByRole('link', { name: 'Casting' })).toHaveAccessibleDescription('Unknown')
    expect(screen.queryByRole('link', { name: 'OCR perception' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Firewall' })).toBeNull()
  })

  it('links System to its overview and keeps health visible when the section is collapsed', () => {
    navigation.pathname = '/system/resources'
    mockPoll(summary)
    render(sidebar())

    const system = screen.getByRole('link', { name: 'System' })
    const toggle = screen.getByRole('button', { name: 'Collapse System menu' })
    expect(system).toHaveAttribute('href', '/system/resources')
    expect(system).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('link', { name: 'Resource usage' })).toBeNull()
    expect(system).not.toHaveAccessibleDescription()
    fireEvent.click(toggle)
    expect(toggle).toHaveAccessibleName('Expand System menu')
    expect(system).toHaveAccessibleDescription('Degraded')
    expect(screen.queryByRole('link', { name: 'Services' })).toBeNull()

    fireEvent.click(toggle)
    expect(system).not.toHaveAccessibleDescription()
    expect(screen.getByRole('link', { name: 'Services' })).toHaveAccessibleDescription('Degraded')
  })

  it('marks the standalone OCR page as current', () => {
    navigation.pathname = '/platform/ocr'
    mockPoll(summary)
    render(sidebar())

    expect(screen.getByRole('link', { name: 'OCR perception' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'OCR perception' })).toHaveAttribute('href', '/platform/ocr')
    expect(screen.getByRole('link', { name: 'Services' })).not.toHaveAttribute('aria-current')
  })
})
