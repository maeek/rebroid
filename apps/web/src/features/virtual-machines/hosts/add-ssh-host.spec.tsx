import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { createHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { agentCommands, connectedState, hostKey, localHost, sshHost } from './host-fixtures'
import { HostsPageClient } from './hosts-page-client'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const push = vi.fn()
vi.mock('@/server/orchestrator/zones/actions', () => ({ placeInZonesAction: vi.fn() }))
vi.mock('@/shared/ui/zones/use-zone-directory', () => ({ useZoneDirectory: () => undefined }))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/host-actions', () => ({
  acceptHostKeyAction: vi.fn(),
  createHostAction: vi.fn(),
  enrolHostAction: vi.fn(),
  reconnectHostAction: vi.fn(),
  rekeyHostAction: vi.fn(),
  updateHostAction: vi.fn()
}))

const hosts = [localHost]
let serverHosts: VirtualMachineHost[] = hosts

beforeEach(() => {
  vi.clearAllMocks()
  serverHosts = hosts
  vi.mocked(getBff).mockImplementation((url: string) => {
    if (url.endsWith('/public-key')) return Promise.resolve(hostKey)
    if (url.includes('/public-key?')) return Promise.reject(new Error('The list is applied in the browser.'))
    if (url.endsWith('/hosts')) return Promise.resolve(serverHosts)
    return Promise.resolve({ hosts: [], machines: [] })
  })
})

const renderPage = () =>
  render(
    <HostsPageClient
      source={{ value: { ok: true, data: hosts } }}
      commands={{ value: agentCommands }}
      dockerEnabled
      featureEnabled
    />,
    { wrapper: QueryClientWrapper }
  )

describe('adding an SSH host', () => {
  const chooseSsh = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add agent' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('radio', { name: /^SSH/ }))
    return dialog
  }
  const fill = async () => {
    const dialog = await chooseSsh()
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Lab 3' } })
    fireEvent.change(within(dialog).getByLabelText(/^Address/), { target: { value: 'lab-3.example.com' } })
    fireEvent.change(within(dialog).getByLabelText(/^User/), { target: { value: 'root' } })
    return dialog
  }
  const created = {
    host: sshHost('lab-3', { state: 'connecting' }, {}, 'Lab 3'),
    enrolment: null,
    publicKey: hostKey
  }
  const submit = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Add agent' }))
  const current = (dialog: HTMLElement) =>
    within(dialog)
      .getAllByRole('listitem', { hidden: true })
      .find(item => item.hasAttribute('data-current'))
      ?.getAttribute('data-step')

  it('ends on a success state with Done once the host is connected', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    serverHosts = [...hosts, sshHost('lab-3', connectedState, {}, 'Lab 3')]
    renderPage()
    const dialog = await fill()
    submit(dialog)
    await within(dialog).findByText('Lab 3 is connected.')
    expect(current(dialog)).toBe('connect')
    expect(within(dialog).queryByRole('button', { name: 'Try now' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(push).toHaveBeenCalledWith('/admin/hosts/lab-3')
  })
})
