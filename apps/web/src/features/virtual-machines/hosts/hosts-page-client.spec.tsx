import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { createHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { connectedState, hostKey, localHost, sshHost } from './host-fixtures'
import { HostsPageClient } from './hosts-page-client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/host-actions', () => ({ createHostAction: vi.fn() }))
vi.mock('@/shared/model/virtual-machines/use-virtual-machine-events', () => ({
  VirtualMachineEventsProvider: ({ children }: { children: React.ReactNode }) => children
}))

const lab1 = sshHost('lab-1', connectedState, {}, 'Lab 1')
const lab2 = sshHost(
  'lab-2',
  { state: 'unreachable', reason: { code: 'connection-refused', message: 'The host refused the connection.' } },
  {},
  'Lab 2'
)
const hosts = [localHost, lab1, lab2]
const consoles: HostConsoleStates = {
  local: { session: 'n/a', failure: null },
  'lab-1': { session: 'open', failure: null },
  'lab-2': { session: 'idle', failure: { reason: 'console_forwarding_refused', at: '2026-12-17T10:00:00Z' } }
}

let serverHosts: VirtualMachineHost[] = hosts

beforeEach(() => {
  serverHosts = hosts
  vi.mocked(getBff).mockImplementation((url: string) => {
    if (url.includes('/public-key')) {
      const from = new URL(url, 'https://localhost').searchParams.get('from')
      return Promise.resolve(from ? { ...hostKey, authorizedKey: `from="${from}" ${hostKey.authorizedKey}` } : hostKey)
    }
    if (url.endsWith('/hosts')) return Promise.resolve(serverHosts)
    if (url.endsWith('/host-consoles')) return Promise.resolve(consoles)
    return Promise.resolve({ hosts: [], machines: [] })
  })
})

const renderPage = (featureEnabled = true, initial = hosts) =>
  render(
    <HostsPageClient
      initialHosts={initial}
      initialConsoles={consoles}
      featureEnabled={featureEnabled}
    />,
    { wrapper: QueryClientWrapper }
  )

const row = (name: string) => {
  const found = screen
    .getAllByRole('row')
    .find(candidate => candidate.hasAttribute('data-grid-row-index') && within(candidate).queryByText(name))
  if (!found) throw new Error(`Row ${name} not found`)
  return found
}

describe('HostsPageClient', () => {
  it('lists each host with its state, versions, KVM and console', () => {
    renderPage()
    const local = row('This server')
    expect(local).toHaveTextContent('Local')
    expect(local).toHaveTextContent('Connected')
    expect(local).toHaveTextContent('10.2.0')
    expect(local).toHaveTextContent('8.2.0')
    expect(local).toHaveTextContent('Yes')
    expect(local).toHaveTextContent('Not applicable')
    expect(row('Lab 1')).toHaveTextContent('Open')
    expect(row('Lab 1')).toHaveTextContent('SSH')
    expect(row('Lab 1')).toHaveTextContent('No')
    const unreachable = row('Lab 2')
    expect(unreachable).toHaveTextContent('Unreachable')
    expect(unreachable).toHaveTextContent('Idle')
    expect(unreachable).toHaveTextContent('The host refused the console channel.')
  })

  it('shows a notice while the feature is off and none while it is on', () => {
    const { unmount } = renderPage(false)
    expect(screen.getByRole('status')).toHaveTextContent('Virtual machines are turned off')
    expect(screen.getByRole('link', { name: 'Feature flags' })).toHaveAttribute('href', '/platform/features')
    unmount()
    renderPage(true)
    expect(screen.queryByText('Virtual machines are turned off')).toBeNull()
  })

  it('says so when there are no hosts', () => {
    renderPage(true, [])
    expect(screen.getByText('No hosts')).toBeInTheDocument()
  })

  it('speaks Polish', () => {
    renderWithLocale(
      <HostsPageClient
        initialHosts={hosts}
        featureEnabled={false}
      />,
      'pl',
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByText('Maszyny wirtualne są wyłączone')).toBeInTheDocument()
    expect(row('Lab 2')).toHaveTextContent('Nieosiągalny')
  })
})

describe('adding a host', () => {
  const fill = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add host' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Lab 3' } })
    fireEvent.change(within(dialog).getByLabelText(/^Address/), { target: { value: 'lab-3.example.com' } })
    fireEvent.change(within(dialog).getByLabelText(/^User/), { target: { value: 'root' } })
    return dialog
  }
  const created = { ...sshHost('lab-3', { state: 'connecting' }, {}, 'Lab 3'), ...hostKey }

  it('asks for the connection details first and keeps the submit disabled until they are filled', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Add host' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/^Port/)).toHaveValue(22)
    expect(within(dialog).getByRole('button', { name: 'Add host' })).toBeDisabled()
    fireEvent.click(within(dialog).getByText('Advanced'))
    expect(within(dialog).getByLabelText('Call pool size')).toHaveValue(3)
    expect(within(dialog).getByLabelText('Expected host key fingerprint')).toBeInTheDocument()
  })

  it('sends the details, then shows the key blocks and waits for the first connection', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    serverHosts = [...hosts, sshHost('lab-3', { state: 'connecting' }, {}, 'Lab 3')]
    renderPage()
    const dialog = await fill()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add host' }))

    await within(dialog).findByText('Waiting for the first connection')
    expect(createHostAction).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Lab 3', address: 'lab-3.example.com', username: 'root', port: 22, poolSize: 3 })
    )
    expect(within(dialog).getByText('Authorize Rebroid on Lab 3')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Public key')).toHaveValue(hostKey.publicKey)
    expect(within(dialog).getByLabelText('authorized_keys line')).toHaveValue(hostKey.authorizedKey)
    expect(within(dialog).getByLabelText('sshd_config block')).toHaveValue(hostKey.suggestedSshdConfig)
    expect(within(dialog).getByRole('button', { name: 'Copy Public key' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Copy authorized_keys line' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Copy sshd_config block' })).toBeInTheDocument()
  })

  it('reads the authorized_keys line again with the from addresses', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    renderPage()
    const dialog = await fill()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add host' }))
    const from = await within(dialog).findByLabelText('From addresses')
    fireEvent.change(from, { target: { value: '10.0.0.5' } })
    await waitFor(() =>
      expect(within(dialog).getByLabelText('authorized_keys line')).toHaveValue(
        `from="10.0.0.5" ${hostKey.authorizedKey}`
      )
    )
  })

  it('says the host connected once the live state reaches connected', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    serverHosts = [...hosts, sshHost('lab-3', connectedState, {}, 'Lab 3')]
    renderPage()
    const dialog = await fill()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add host' }))
    await within(dialog).findByText('Host Lab 3 is connected.')
    expect(within(dialog).queryByText('Waiting for the first connection')).toBeNull()
  })

  it('keeps the form open with the failure when the host is refused', async () => {
    vi.mocked(createHostAction).mockResolvedValue(
      actionError({ message: 'A host named Lab 3 already exists.', code: 'conflict' })
    )
    renderPage()
    const dialog = await fill()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add host' }))
    await within(dialog).findByText('A host named Lab 3 already exists.')
    expect(within(dialog).queryByText('Waiting for the first connection')).toBeNull()
  })
})
