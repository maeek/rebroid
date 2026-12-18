import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import {
  createHostAction,
  reconnectHostAction,
  updateHostAction
} from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { connectedState, hostKey, localHost, sshHost } from './host-fixtures'
import { HostsPageClient } from './hosts-page-client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search)
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/host-actions', () => ({
  createHostAction: vi.fn(),
  reconnectHostAction: vi.fn(),
  updateHostAction: vi.fn()
}))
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

  it('shows no feature notice', () => {
    renderPage(true)
    expect(screen.queryByText('Virtual machines are turned off')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says so when there are no hosts', () => {
    renderPage(true, [])
    expect(screen.getByText('No hosts')).toBeInTheDocument()
  })

  it('speaks Polish', () => {
    renderWithLocale(
      <HostsPageClient
        initialHosts={hosts}
        featureEnabled
      />,
      'pl',
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('button', { name: 'Dodaj hosta' })).toBeInTheDocument()
    expect(row('Lab 2')).toHaveTextContent('Nieosiągalny')
  })
})

describe('hosts grid filters and actions', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('filters by state from the URL and writes a changed filter back', async () => {
    window.history.replaceState(null, '', '/?state=unreachable')
    renderPage()
    expect(screen.queryByText('Lab 1')).toBeNull()
    expect(screen.getByText('Lab 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Filters/ }))
    expect(await screen.findByText('Filter hosts')).toBeInTheDocument()
  })

  it('tries a host now from its row action', async () => {
    vi.mocked(reconnectHostAction).mockResolvedValue(actionOk(lab2))
    renderPage()
    fireEvent.click(within(row('Lab 2')).getByRole('button', { name: 'Try Lab 2 now' }))
    await waitFor(() => expect(reconnectHostAction).toHaveBeenCalledWith('lab-2'))
  })

  it('asks before disabling the selected hosts and leaves the local host out', async () => {
    vi.mocked(updateHostAction).mockImplementation(async id => actionOk(sshHost(id, { state: 'disabled' })))
    renderPage()
    for (const name of ['This server', 'Lab 1', 'Lab 2']) fireEvent.click(within(row(name)).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Disable 2 hosts?')).toBeInTheDocument()
    expect(updateHostAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable' }))
    await waitFor(() => expect(updateHostAction).toHaveBeenCalledTimes(2))
    expect(updateHostAction).toHaveBeenCalledWith('lab-1', { enabled: false })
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
  const submit = (dialog: HTMLElement) =>
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add host and continue' }))
  const current = (dialog: HTMLElement) =>
    within(dialog)
      .getAllByRole('listitem', { hidden: true })
      .find(item => item.hasAttribute('data-current'))
      ?.getAttribute('data-step')

  it('asks for the connection details first and keeps the submit disabled until they are filled', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Add host' }))
    const dialog = await screen.findByRole('dialog')
    expect(current(dialog)).toBe('details')
    expect(within(dialog).getByText('Step 1 of 3: Details')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Port/)).toHaveValue(22)
    expect(within(dialog).getByRole('button', { name: 'Add host and continue' })).toBeDisabled()
    fireEvent.click(within(dialog).getByText('Advanced'))
    expect(within(dialog).getByLabelText('Call pool size')).toHaveValue(3)
    expect(within(dialog).getByLabelText('Expected host key fingerprint')).toBeInTheDocument()
  })

  it('sends the details, then says where the key goes and gives one command for the host', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    serverHosts = [...hosts, sshHost('lab-3', { state: 'connecting' }, {}, 'Lab 3')]
    renderPage()
    const dialog = await fill()
    submit(dialog)

    await within(dialog).findByText('Authorize Rebroid on Lab 3')
    expect(createHostAction).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Lab 3', address: 'lab-3.example.com', username: 'root', port: 22, poolSize: 3 })
    )
    expect(current(dialog)).toBe('authorize')
    expect(dialog).toHaveTextContent('a key, never a password')
    expect(dialog).toHaveTextContent('~root/.ssh/authorized_keys')
    const command = within(dialog).getByLabelText('Run this on the host as root') as HTMLTextAreaElement
    expect(command.value).toContain('mkdir -p ~/.ssh && chmod 700 ~/.ssh')
    expect(command.value).toContain('grep -qxF --')
    expect(command.value).toContain(hostKey.authorizedKey)
    expect(within(dialog).getByRole('button', { name: 'Copy Run this on the host as root' })).toBeInTheDocument()
    // The raw line, the public key and the sshd block stay behind their disclosures.
    expect(within(dialog).getByLabelText('authorized_keys line')).toHaveValue(hostKey.authorizedKey)
    expect(within(dialog).getByLabelText('sshd_config block')).toHaveValue(hostKey.suggestedSshdConfig)
    expect(within(dialog).getByText('Restrict this account further (optional)')).toBeInTheDocument()
  })

  it('puts the from addresses into the line and the command', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    renderPage()
    const dialog = await fill()
    submit(dialog)
    const from = await within(dialog).findByLabelText('Restrict by address')
    fireEvent.change(from, { target: { value: '10.0.0.5' } })
    await waitFor(() =>
      expect(within(dialog).getByLabelText('authorized_keys line')).toHaveValue(
        `from="10.0.0.5" ${hostKey.authorizedKey}`
      )
    )
    expect((within(dialog).getByLabelText('Run this on the host as root') as HTMLTextAreaElement).value).toContain(
      'from="10.0.0.5"'
    )
  })

  it('moves to the connection step on request and goes back', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    serverHosts = [...hosts, sshHost('lab-3', { state: 'connecting' }, {}, 'Lab 3')]
    renderPage()
    const dialog = await fill()
    submit(dialog)
    fireEvent.click(await within(dialog).findByRole('button', { name: 'I added the key' }))
    expect(current(dialog)).toBe('connect')
    expect(within(dialog).getByRole('list', { name: 'Connection progress' })).toBeInTheDocument()
    expect(dialog).toHaveTextContent('Rebroid is connecting now.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }))
    expect(current(dialog)).toBe('authorize')
  })

  it('explains a key the host has not accepted and tries again on request', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    const waiting = sshHost(
      'lab-3',
      { state: 'unreachable', reason: { code: 'authentication-failed', message: 'x' } },
      {},
      'Lab 3'
    )
    serverHosts = [...hosts, waiting]
    vi.mocked(reconnectHostAction).mockResolvedValue(actionOk(sshHost('lab-3', connectedState, {}, 'Lab 3')))
    renderPage()
    const dialog = await fill()
    submit(dialog)
    fireEvent.click(await within(dialog).findByRole('button', { name: 'I added the key' }))
    await within(dialog).findByText(/did not accept Rebroid's key for root/)
    expect(dialog).toHaveTextContent('retries by itself')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try now' }))
    await waitFor(() => expect(reconnectHostAction).toHaveBeenCalledWith('lab-3'))
  })

  it('ends on a success state with Done once the host is connected', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    serverHosts = [...hosts, sshHost('lab-3', connectedState, {}, 'Lab 3')]
    renderPage()
    const dialog = await fill()
    submit(dialog)
    await within(dialog).findByText('Host Lab 3 is connected.')
    expect(current(dialog)).toBe('connect')
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Try now' })).toBeNull()
  })

  it('keeps the form open with the failure when the host is refused', async () => {
    vi.mocked(createHostAction).mockResolvedValue(
      actionError({ message: 'A host named Lab 3 already exists.', code: 'conflict' })
    )
    renderPage()
    const dialog = await fill()
    submit(dialog)
    await within(dialog).findByText('A host named Lab 3 already exists.')
    expect(current(dialog)).toBe('details')
  })
})
