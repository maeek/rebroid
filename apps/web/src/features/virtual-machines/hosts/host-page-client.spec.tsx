import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { agentHost, connectedState, localHost } from './host-fixtures'
import { HostPageClient, type HostView } from './host-page-client'
import type { HostInventory } from './host-inventory-summary'
import type { DockerEngine } from '@/shared/contracts/platform'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const replace = vi.fn()
const refresh = vi.fn()
vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('@/server/orchestrator/zones/actions', () => ({ placeInZonesAction: vi.fn() }))
vi.mock('@/shared/ui/zones/use-zone-directory', () => ({ useZoneDirectory: () => undefined }))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace, refresh })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/host-actions', () => ({
  acceptHostKeyAction: vi.fn(),
  enrolHostAction: vi.fn(),
  reconnectHostAction: vi.fn(),
  rekeyHostAction: vi.fn(),
  removeHostAction: vi.fn(),
  updateHostAction: vi.fn()
}))

let served: VirtualMachineHost[] = []
const resources = {
  collectedAt: '2026-12-18T10:00:00.000Z',
  cpuCount: 4,
  cpu: { userNs: 100, kernelNs: 0, idleNs: 900, iowaitNs: 0 },
  memory: { totalKib: 1000, freeKib: 400, buffersKib: 100, cachedKib: 200 }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockImplementation((url: string) => {
    if (url.endsWith('/hosts')) return Promise.resolve(served)
    if (url.endsWith('/resources')) return Promise.resolve(resources)
    if (url.includes('/metrics?')) return new Promise(() => undefined)
    return Promise.resolve({ hosts: [], machines: [] })
  })
})

const renderHost = (
  host: VirtualMachineHost,
  featureEnabled = true,
  view: HostView = 'settings',
  inventory: Omit<HostInventory, 'machines'> = { networks: null, pools: null },
  dockerEnabled = true
) => {
  served = [localHost, host]
  return render(
    <HostPageClient
      hostId={host.id}
      initialHosts={served}
      featureEnabled={featureEnabled}
      dockerEnabled={dockerEnabled}
      remoteDesktopsEnabled
      view={view}
      inventory={{ value: inventory }}
    />,
    { wrapper: QueryClientWrapper }
  )
}

const renderOverview = (host: VirtualMachineHost, featureEnabled = true) => renderHost(host, featureEnabled, 'overview')

const sections = () => screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)

describe('the local host', () => {
  it('has the same tabs as other hosts', () => {
    renderOverview(localHost)
    expect(sections()).toEqual(['Resources', 'Overview', 'On this agent'])
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/admin/hosts/local/settings')
  })
})

describe('Docker of an agent', () => {
  const engine: DockerEngine = {
    hostname: 'attic',
    serverVersion: '29.1.0',
    operatingSystem: 'Debian 13',
    architecture: 'x86_64',
    kernelVersion: '6.12.0',
    cpus: 8,
    memoryBytes: 16 * 1024 ** 3,
    dataRoot: '/var/lib/docker',
    storageDriver: 'overlay2',
    details: {
      containers: { total: 24, running: 20, paused: 1, stopped: 3 },
      images: 61,
      loggingDriver: 'json-file',
      cgroupDriver: 'systemd',
      cgroupVersion: '2',
      defaultRuntime: 'runc',
      runtimes: ['nvidia', 'runc'],
      liveRestore: false,
      securityOptions: ['apparmor', 'seccomp'],
      registryMirrors: [],
      insecureRegistries: ['lab:5000'],
      usesProxy: false,
      warnings: ['No swap limit support']
    }
  }
  const docked = agentHost('lab-1', connectedState, {
    agent: { version: '0.9.0', address: '192.0.2.10', duplicate: null, services: ['libvirt', 'engine'] }
  })
  const answer = (value: Promise<DockerEngine>) =>
    vi
      .mocked(getBff)
      .mockImplementation((url: string) =>
        url.endsWith('/engine') ? value : Promise.resolve(url.endsWith('/hosts') ? served : { hosts: [], machines: [] })
      )

  it('shows what the engine holds and how it is set up', async () => {
    answer(Promise.resolve(engine))
    renderHost(docked, true, 'docker')
    expect(await screen.findByRole('link', { name: '20' })).toHaveAttribute(
      'href',
      '/admin/docker/containers?host=lab-1'
    )
    expect(sections()).toEqual(['Engine', 'How containers run', 'Security and registries'])
    expect(screen.getByText('Docker warns')).toBeVisible()
    expect(screen.getByText('No swap limit support')).toBeVisible()
    const security = screen.getByRole('region', { name: 'Security and registries' })
    expect(security).toHaveTextContent('apparmorseccomp')
    expect(security).toHaveTextContent('Unchecked registrieslab:5000')
    expect(security).toHaveTextContent('Registry mirrorsNone')
    expect(screen.getByRole('region', { name: 'How containers run' })).toHaveTextContent('Cgroupsv2, systemd')
  })
})

describe('the features of an agent', () => {
  it('cannot turn on the Docker that an agent does not serve', () => {
    renderHost(agentHost('lab-1', connectedState))
    const docker = screen.getByRole('switch', { name: 'Docker' })
    expect(docker).not.toBeChecked()
    expect(docker).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText(/set up without Docker/)).toBeVisible()
  })
})
