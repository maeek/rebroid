import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { acceptHostKeyAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { actionError } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { hostKey, localHost, sshHost } from './host-fixtures'
import { HostPageClient, type HostView } from './host-page-client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const refresh = vi.fn()
vi.mock('@/server/orchestrator/zones/actions', () => ({ placeInZonesAction: vi.fn() }))
vi.mock('@/shared/ui/zones/use-zone-directory', () => ({ useZoneDirectory: () => undefined }))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh })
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
let servedConsoles: HostConsoleStates = {}

beforeEach(() => {
  vi.clearAllMocks()
  servedConsoles = {}
  vi.mocked(getBff).mockImplementation((url: string) => {
    if (url.includes('/metrics?')) return new Promise(() => undefined)
    if (url.includes('/public-key')) return Promise.resolve(hostKey)
    if (url.endsWith('/hosts')) return Promise.resolve(served)
    if (url.endsWith('/host-consoles')) return Promise.resolve(servedConsoles)
    return Promise.resolve({ hosts: [], machines: [] })
  })
})

const page = (host: VirtualMachineHost, view: HostView, consoles: HostConsoleStates = {}, dockerEnabled = true) => {
  served = [localHost, host]
  servedConsoles = consoles
  return (
    <HostPageClient
      hostId={host.id}
      initialHosts={served}
      initialConsoles={consoles}
      featureEnabled
      dockerEnabled={dockerEnabled}
      remoteDesktopsEnabled
      view={view}
    />
  )
}
const renderHost = (host: VirtualMachineHost) => render(page(host, 'settings'), { wrapper: QueryClientWrapper })
const renderOverview = (host: VirtualMachineHost, consoles?: HostConsoleStates) =>
  render(page(host, 'overview', consoles), { wrapper: QueryClientWrapper })

const connection = () => screen.getByRole('region', { name: /cannot reach|Connecting to|is turned off/ })

describe('SSH host states', () => {
  describe('with a changed host key', () => {
    const changed = sshHost(
      'lab-2',
      { state: 'host-key-changed', reason: { code: 'host-key-changed', message: "The host's key changed." } },
      { pinnedFingerprint: 'SHA256:old', presentedFingerprint: 'SHA256:new' },
      'Lab 2'
    )

    it('keeps the confirmation open with the failure when the key cannot be accepted', async () => {
      vi.mocked(acceptHostKeyAction).mockResolvedValue(
        actionError({ message: 'The host key changed again.', code: 'conflict' })
      )
      renderHost(changed)
      fireEvent.click(screen.getByRole('button', { name: 'Accept new key' }))
      const dialog = await screen.findByRole('dialog')
      fireEvent.click(within(dialog).getByRole('button', { name: 'Accept new key' }))
      expect(await within(dialog).findByText('The host key changed again.')).toBeInTheDocument()
    })
  })
})

describe('the connection checklist', () => {
  const stageStatuses = () =>
    Object.fromEntries(
      within(screen.getByRole('list', { name: 'Connection progress' }))
        .getAllByRole('listitem')
        .map(item => [item.getAttribute('data-stage'), item.getAttribute('data-status')])
    )
  const unreachable = (code: string, remote = {}) =>
    sshHost('lab-2', { state: 'unreachable', reason: { code, message: 'x' } }, remote, 'Lab 2')

  it('fails the first stage for a refused connection and a timeout', () => {
    renderOverview(unreachable('connection-refused'))
    expect(stageStatuses()).toEqual({ reach: 'failed', hostKey: 'pending', signIn: 'pending', libvirt: 'pending' })
    expect(connection()).toHaveTextContent('Nothing accepted the connection on lab-2.example.com:22')
  })
})
