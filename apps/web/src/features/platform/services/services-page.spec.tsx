import { useState } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { previewFeature } from '@/shared/testing/preview-features'
import { renderWithLocale } from '@/test/i18n'
import { WithQueries } from '@/test/with-queries'
import { PlatformServicesPage, type PlatformServicesData } from './services-page'
import { servicesPreviewHealth } from './services-preview'
import type { OrchestratorHealth, ServiceHealth } from '@/shared/contracts/diagnostics'
import type { FeatureFlagManifest, FeatureFlagState } from '@/shared/contracts/feature-flags'
import type { Streamed } from '@/shared/model/streamed'

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn()
}))

vi.mock('next/navigation', async () => ({
  usePathname: () => '/admin/system/health',
  useRouter: () => navigation,
  useSearchParams: (await import('@/shared/testing/address-search-params')).useAddressSearchParams
}))

vi.mock('@/features/platform/system/system-resources-page', () => ({
  SystemResources: ({ children }: { children: React.ReactNode }) => <div>Host vitals{children}</div>
}))

const feature = (key: FeatureFlagState['key']): FeatureFlagState => previewFeature(key, 'display', 'Service feature.')

const manifest: FeatureFlagManifest = {
  revision: 1,
  features: [feature('feature.ocr'), feature('feature.firewall')]
}

const ServicesPage = (data: PlatformServicesData) => (
  <WithQueries>
    <PlatformServicesPage source={{ value: data }} />
  </WithQueries>
)

describe('PlatformServicesPage', () => {
  it('lists the services with their links while their state is still read', async () => {
    let answer: (data: PlatformServicesData) => void = () => {}
    const pending = new Promise<PlatformServicesData>(resolve => {
      answer = resolve
    })
    render(
      <FeatureFlagsProvider manifest={manifest}>
        <WithQueries>
          <PlatformServicesPage source={{ pending }} />
        </WithQueries>
      </FeatureFlagsProvider>
    )
    const docker = screen.getByRole('row', { name: 'View details for Docker' })
    expect(within(docker).getByRole('link', { name: 'Docker' })).toHaveAttribute('href', '/admin/docker')
    expect(docker).not.toHaveTextContent(/Healthy|Unknown/)
    expect(screen.queryByRole('alert')).toBeNull()

    answer({ initialHealth: servicesPreviewHealth, initialSettings: defaultOrchestratorUiSettings })
    expect(await within(docker).findByText('Healthy')).toBeVisible()
  })

  it('confirms a refresh when the state of the services has been read again', async () => {
    const data = { initialHealth: servicesPreviewHealth, initialSettings: defaultOrchestratorUiSettings }
    const { promise, resolve } = Promise.withResolvers<PlatformServicesData>()
    const Page = () => {
      const [source, setSource] = useState<Streamed<PlatformServicesData>>({ value: data })
      navigation.refresh.mockImplementation(() => setSource({ pending: promise }))
      return <PlatformServicesPage source={source} />
    }
    render(
      <FeatureFlagsProvider manifest={manifest}>
        <WithQueries>
          <Page />
        </WithQueries>
      </FeatureFlagsProvider>
    )
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    fireEvent.click(refresh)
    expect(refresh).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('Updated')).toBeNull()
    await act(async () => resolve(structuredClone(data)))
    expect(refresh).not.toHaveAttribute('aria-busy')
    expect(screen.getByText('Updated')).toBeInTheDocument()
  })

  it('shows one page failure instead of unknown rows and editable fallback settings on initial outage', () => {
    render(
      <FeatureFlagsProvider manifest={manifest}>
        <ServicesPage
          initialSettings={defaultOrchestratorUiSettings}
          initialHealth={null}
        />
      </FeatureFlagsProvider>
    )
    expect(screen.getByRole('heading', { name: 'Services unavailable' })).toBeVisible()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('shows all five services with observed health and infrastructure destinations', () => {
    render(
      <FeatureFlagsProvider manifest={manifest}>
        <ServicesPage
          initialSettings={defaultOrchestratorUiSettings}
          initialHealth={servicesPreviewHealth}
        />
      </FeatureFlagsProvider>
    )
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(6)
    expect(within(screen.getByRole('table')).getAllByRole('link', { name: 'View details' })).toHaveLength(5)
    const docker = screen.getByRole('row', { name: 'View details for Docker' })
    expect(docker).toHaveTextContent('Healthy')
    expect(within(docker).getByRole('link', { name: 'Docker' })).toHaveAttribute('href', '/admin/docker')
    expect(screen.getByRole('row', { name: 'View details for Firewall agent' })).toHaveTextContent('Offline')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.queryByText('Configured')).not.toBeInTheDocument()
  })
  it('leaves out Docker and Display where they are not in use', () => {
    const unused = { ok: false, status: 'disabled', message: 'Not checked.' } satisfies ServiceHealth
    render(
      <FeatureFlagsProvider manifest={manifest}>
        <ServicesPage
          initialSettings={defaultOrchestratorUiSettings}
          initialHealth={{
            ...servicesPreviewHealth,
            services: { ...servicesPreviewHealth.services, docker: unused, runtime: unused, display: unused }
          }}
        />
      </FeatureFlagsProvider>
    )
    expect(screen.getByRole('row', { name: 'View details for Firewall agent' })).toBeVisible()
    expect(screen.queryByRole('row', { name: 'View details for Docker' })).toBeNull()
    expect(screen.queryByRole('row', { name: /Display service/ })).toBeNull()
  })
  it('shows Display as a service row linking to Casting', async () => {
    const links = Promise.withResolvers<{ display: { id: string; name: string } }>()
    render(
      <FeatureFlagsProvider manifest={manifest}>
        <ServicesPage
          initialSettings={defaultOrchestratorUiSettings}
          initialHealth={servicesPreviewHealth}
          pendingContainers={links.promise}
        />
      </FeatureFlagsProvider>
    )

    const displayRow = screen.getByRole('row', { name: /Display service/ })
    const sessionsLink = within(displayRow).getByRole('link', { name: 'View details' })

    expect(displayRow).toHaveTextContent('Healthy')
    expect(displayRow).toHaveTextContent('Managed internally')
    expect(sessionsLink.getAttribute('href')).toBe('/admin/android/display')
    expect(within(displayRow).queryByRole('link', { name: 'View logs for Display service' })).toBeNull()
    links.resolve({ display: { id: 'display-id', name: 'rebroid-display-sidecar' } })
    const containerLink = await within(displayRow).findByRole('link', {
      name: 'Open Docker container for Display service'
    })
    const logsLink = within(displayRow).getByRole('link', { name: 'View logs for Display service' })
    expect(containerLink).toHaveAttribute('href', '/admin/docker/containers/local/display-id')
    expect(logsLink).toHaveAttribute('href', '/admin/docker/containers/local/display-id/logs')
    expect(screen.queryByRole('navigation', { name: 'Services sections' })).toBeNull()
  })

  it('shows the stream relay only where one is installed', () => {
    const page = (health: OrchestratorHealth) => (
      <FeatureFlagsProvider manifest={manifest}>
        <ServicesPage
          initialSettings={defaultOrchestratorUiSettings}
          initialHealth={health}
        />
      </FeatureFlagsProvider>
    )
    const withRelay = (relay: ServiceHealth): OrchestratorHealth => ({
      ...servicesPreviewHealth,
      services: { ...servicesPreviewHealth.services, 'stream-relay': { 'stream-relay': relay } }
    })
    const { rerender } = render(page(servicesPreviewHealth))
    expect(screen.queryByRole('row', { name: /Stream relay/ })).toBeNull()

    rerender(page(withRelay({ ok: true, status: 'healthy', message: 'The stream relay is responding.' })))
    expect(screen.getByRole('row', { name: 'View details for Stream relay' })).toHaveTextContent('Healthy')

    rerender(page(withRelay({ ok: false, status: 'unhealthy', message: 'The stream relay does not answer.' })))
    expect(screen.getByRole('row', { name: 'View details for Stream relay' })).toHaveTextContent('Unhealthy')
  })

  it('warns above the services when the server disk is low, and says when new work is refused', () => {
    const page = (level: string | null, freeGib = 0) => {
      const disk = {
        ok: false,
        status: 'unhealthy' as const,
        message: 'Disk.',
        details: { level, freeBytes: freeGib * 1024 ** 3, minimumBytes: 10 * 1024 ** 3 }
      }
      return (
        <FeatureFlagsProvider manifest={manifest}>
          <ServicesPage
            initialSettings={defaultOrchestratorUiSettings}
            initialHealth={{
              ...servicesPreviewHealth,
              services: { ...servicesPreviewHealth.services, ...(level && { 'host-disk': { 'host-disk': disk } }) }
            }}
          />
        </FeatureFlagsProvider>
      )
    }
    const { rerender } = render(page(null))
    expect(screen.queryByText(/Server disk space/)).toBeNull()

    rerender(page('ok', 200))
    expect(screen.queryByText(/Server disk space/)).toBeNull()

    rerender(page('low', 15))
    expect(screen.getByText('Server disk space is low')).toBeVisible()
    expect(screen.getByText('15 GB free. The minimum is 10 GB.')).toBeVisible()

    rerender(page('short', 4))
    expect(screen.getByRole('alert')).toHaveTextContent('Server disk space is below the minimum')
    expect(screen.getByRole('alert')).toHaveTextContent('4 GB free. The minimum is 10 GB.')
  })

  it('opens the service destination when its row is activated', () => {
    render(
      <FeatureFlagsProvider manifest={manifest}>
        <ServicesPage
          initialSettings={defaultOrchestratorUiSettings}
          initialHealth={servicesPreviewHealth}
        />
      </FeatureFlagsProvider>
    )

    const ocr = screen.getByRole('row', { name: 'View details for OCR perception' })
    expect(within(ocr).getByRole('link', { name: 'OCR perception' })).toHaveAttribute('href', '/admin/integrations/ocr')
    fireEvent.click(ocr)
    expect(navigation.push).toHaveBeenCalledWith('/admin/integrations/ocr')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(navigation.replace).not.toHaveBeenCalled()
    expect(navigation.refresh).not.toHaveBeenCalled()
    const firewall = screen.getByRole('row', { name: 'View details for Firewall agent' })
    expect(within(firewall).getByRole('link', { name: 'Firewall agent' })).toHaveAttribute(
      'href',
      '/admin/networking/firewall'
    )
    fireEvent.click(firewall)
    expect(navigation.push).toHaveBeenCalledWith('/admin/networking/firewall')

    fireEvent.keyDown(screen.getByRole('row', { name: 'View details for Display service' }), { key: 'Enter' })

    expect(navigation.push).toHaveBeenCalledWith('/admin/android/display')
  })

  it('hides services for disabled or unsupported features even if their health was previously available', () => {
    render(
      <FeatureFlagsProvider
        manifest={{
          revision: 1,
          features: [
            { ...feature('feature.ocr'), enabled: false },
            { ...feature('feature.firewall'), supported: false }
          ]
        }}
      >
        <ServicesPage
          initialSettings={defaultOrchestratorUiSettings}
          initialHealth={servicesPreviewHealth}
        />
      </FeatureFlagsProvider>
    )
    expect(screen.getByRole('link', { name: 'Display service' })).toHaveAttribute('href', '/admin/android/display')
    expect(screen.queryByRole('columnheader', { name: 'Timeout' })).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Settings' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('row', { name: /OCR perception|Firewall agent/ })).toBeNull()
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(4)
  })

  it('uses reported disabled status when the feature manifest is unavailable', () => {
    render(
      <FeatureFlagsProvider manifest={null}>
        <ServicesPage
          initialSettings={defaultOrchestratorUiSettings}
          initialHealth={servicesPreviewHealth}
        />
      </FeatureFlagsProvider>
    )
    expect(screen.queryByRole('row', { name: /OCR perception/ })).toBeNull()
    expect(screen.getByRole('row', { name: /Firewall agent/ })).toHaveTextContent('Offline')
  })

  describe('virtual machine hosts', () => {
    const hostEntry = (
      hostId: string,
      name: string,
      kind: 'local' | 'agent' | 'ssh',
      state: string,
      extra: Record<string, unknown> = {}
    ): ServiceHealth => ({
      ok: state === 'connected',
      status: state === 'connected' ? 'healthy' : 'offline',
      message: state === 'connected' ? 'Connected' : 'The host is unreachable.',
      details: { hostId, name, kind, state, ...extra }
    })
    const withHosts: OrchestratorHealth = {
      ...servicesPreviewHealth,
      services: {
        ...servicesPreviewHealth.services,
        libvirt: {
          local: hostEntry('local', 'This host', 'local', 'connected'),
          lab: hostEntry('lab', 'Lab server', 'agent', 'unreachable'),
          rack: hostEntry('rack', 'Rack server', 'agent', 'connected'),
          attic: hostEntry('attic', 'Attic server', 'ssh', 'connected', {
            console: { lastFailure: null, sshSession: 'idle' }
          }),
          cellar: hostEntry('cellar', 'Cellar server', 'ssh', 'connected', {
            console: {
              lastFailure: { reason: 'console_forwarding_refused', at: '2026-12-17T10:00:00Z' },
              sshSession: 'open'
            }
          })
        }
      }
    }
    const renderPage = (health: OrchestratorHealth, locale?: 'pl') => {
      const ui = (
        <FeatureFlagsProvider manifest={manifest}>
          <ServicesPage
            initialSettings={defaultOrchestratorUiSettings}
            initialHealth={health}
          />
        </FeatureFlagsProvider>
      )
      return locale ? renderWithLocale(ui, locale) : render(ui)
    }

    it('lists one row per host with its state and kind', () => {
      renderPage(withHosts)

      const local = screen.getByRole('row', { name: 'View details for This host' })
      expect(local).toHaveTextContent('Healthy')
      expect(local).toHaveTextContent('Local host')
      const lab = screen.getByRole('row', { name: 'View details for Lab server' })
      expect(lab).toHaveTextContent('Offline')
      expect(within(lab).getByRole('link', { name: 'Lab server' })).toHaveAttribute('href', '/admin/hosts/lab')
      const rack = screen.getByRole('row', { name: 'View details for Rack server' })
      expect(rack).toHaveTextContent('Remote host')
      expect(rack).not.toHaveTextContent('Console')
    })

    it('shows the console line of SSH hosts', () => {
      renderPage(withHosts)
      expect(screen.getByRole('row', { name: 'View details for Attic server' })).toHaveTextContent(
        'Console: SSH session idle'
      )
      expect(screen.getByRole('row', { name: 'View details for Cellar server' })).toHaveTextContent(
        'Console: last channel was refused'
      )
    })

    it('lists them in Polish', () => {
      renderPage(withHosts, 'pl')

      const lab = screen.getByRole('row', { name: /Lab server/ })
      expect(lab).toHaveTextContent('Host zdalny')
      expect(screen.getByRole('row', { name: /Attic server/ })).toHaveTextContent('Konsola: sesja SSH bezczynna')
    })

    it('shows one row for the backend when the hosts could not be read', () => {
      renderPage({
        ...withHosts,
        services: {
          ...withHosts.services,
          libvirt: { ok: false, status: 'offline', message: 'Virtual machine hosts are unavailable.' }
        }
      })

      const row = screen.getByRole('row', { name: 'View details for Virtual machine hosts' })
      expect(row).toHaveTextContent('Offline')
      expect(within(row).getByRole('link', { name: 'Virtual machine hosts' })).toHaveAttribute('href', '/admin/hosts')
    })

    it('shows no host rows without the contribution', () => {
      renderPage(servicesPreviewHealth)

      expect(screen.queryByText('Console: local socket')).toBeNull()
      expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(6)
    })
  })
})
