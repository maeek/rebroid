import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import {
  createHostAction,
  enrolHostAction,
  reconnectHostsAction,
  removeHostAction,
  setHostsEnabledAction
} from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import {
  agentCommand,
  agentCommands,
  agentHost,
  connectedState,
  dockerAgentCommand,
  hostEnrolment,
  localHost,
  sshHost
} from './host-fixtures'
import { HostsPageClient } from './hosts-page-client'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search)
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/host-actions', () => ({
  createHostAction: vi.fn(),
  enrolHostAction: vi.fn(),
  reconnectHostsAction: vi.fn(),
  removeHostAction: vi.fn(),
  setHostsEnabledAction: vi.fn()
}))

const lab1 = agentHost('lab-1', connectedState, { name: 'Lab 1' })
const lab2 = agentHost(
  'lab-2',
  { state: 'unreachable', reason: { code: 'agent-disconnected', message: 'The agent is not connected.' } },
  { name: 'Lab 2' }
)
const hosts = [localHost, lab1, lab2]

let serverHosts: VirtualMachineHost[] = hosts

beforeEach(() => {
  vi.clearAllMocks()
  serverHosts = hosts
  vi.mocked(getBff).mockImplementation((url: string) => {
    if (url.endsWith('/hosts')) return Promise.resolve(serverHosts)
    return Promise.resolve({ hosts: [], machines: [] })
  })
})

const renderPage = (featureEnabled = true, initial = hosts, dockerEnabled = true) =>
  render(
    <HostsPageClient
      source={{ value: { ok: true, data: initial } }}
      commands={{ value: agentCommands }}
      dockerEnabled={dockerEnabled}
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
  it('lists each host with its state, versions and KVM', () => {
    renderPage()
    const local = row('This server')
    expect(local).toHaveTextContent('Local')
    // The others show their address here.
    expect(local).toHaveTextContent('Local socket')
    expect(local).toHaveTextContent('Connected')
    expect(local).toHaveTextContent('10.2.0')
    expect(local).toHaveTextContent('8.2.0')
    expect(local).toHaveTextContent('Yes')
    expect(row('Lab 1')).toHaveTextContent('Agent')
    expect(row('Lab 1')).toHaveTextContent('192.0.2.10')
    expect(row('Lab 1')).toHaveTextContent('No')
    expect(row('Lab 2')).toHaveTextContent('Unreachable')
  })

  it('shows no feature notice', () => {
    renderPage(true)
    expect(screen.queryByText('Virtual machines are turned off')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('confirms a refresh that found nothing new', async () => {
    vi.mocked(getBff).mockImplementation(async (url: string) =>
      structuredClone(url.endsWith('/hosts') ? hosts : { hosts: [], machines: [] })
    )
    renderPage()
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    fireEvent.click(refresh)
    expect(refresh).toHaveAttribute('aria-busy', 'true')
    expect(await screen.findByText('Updated')).toBeInTheDocument()
  })

  it('says so when there are no hosts', () => {
    renderPage(true, [])
    expect(screen.getByText('No agents')).toBeInTheDocument()
  })

  it('shows what each host has, and only Docker while virtual machines are off', async () => {
    const docker = { version: '0.9.0', address: '192.0.2.10', duplicate: null, services: ['engine'] }
    renderPage(false, [agentHost('lab-1', { state: 'connected' }, { name: 'Lab 1', agent: docker })])
    expect(row('Lab 1')).toHaveTextContent('Docker')
    expect(screen.queryByRole('columnheader', { name: /^QEMU/ })).toBeNull()

    // An agent with Docker is all there is to add.
    fireEvent.click(screen.getByRole('button', { name: 'Add agent' }))
    expect(await screen.findByText(/docker\.sock/)).toBeVisible()
    expect(screen.queryByText('SSH')).toBeNull()
    expect(screen.queryByRole('checkbox', { name: /Docker/ })).toBeNull()
  })

  it('speaks Polish', () => {
    renderWithLocale(
      <HostsPageClient
        source={{ value: { ok: true, data: hosts } }}
        commands={{ value: agentCommands }}
        dockerEnabled
        featureEnabled
      />,
      'pl',
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('button', { name: 'Dodaj agenta' })).toBeInTheDocument()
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
    expect(await screen.findByText('Filter agents')).toBeInTheDocument()
  })

  it('enables a disabled host from its row, and offers the local host nothing', async () => {
    const off = agentHost('lab-2', { state: 'disabled' }, { name: 'Lab 2' })
    vi.mocked(setHostsEnabledAction).mockResolvedValue(
      actionOk([actionOk({ ...off, enabled: true, state: { state: 'connecting' } })])
    )
    serverHosts = [localHost, lab1, off]
    renderPage(true, serverHosts)
    expect(within(row('This server')).queryByRole('button', { name: /^(Enable|Disable)/ })).toBeNull()
    fireEvent.click(within(row('Lab 2')).getByRole('button', { name: 'Enable Lab 2' }))
    await waitFor(() => expect(setHostsEnabledAction).toHaveBeenCalledWith(['lab-2'], true))
  })

  it('removes a host from its row menu after its name is typed, and never the local one', async () => {
    vi.mocked(removeHostAction).mockResolvedValue(actionOk(undefined))
    renderPage()
    fireEvent.contextMenu(row('This server'))
    const local = await screen.findByRole('menu')
    expect(within(local).queryByRole('menuitem', { name: 'Remove agent' })).toBeNull()
    expect(within(local).getByRole('menuitem', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/admin/hosts/local/settings'
    )
    fireEvent.keyDown(local, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    fireEvent.contextMenu(row('Lab 1'))
    const remove = await screen.findByRole('menuitem', { name: 'Remove agent' })
    expect(remove).toHaveAttribute('data-variant', 'danger')
    expect(screen.getByRole('menuitem', { name: 'Settings' })).toHaveAttribute('href', '/admin/hosts/lab-1/settings')
    fireEvent.click(remove)
    const dialog = within(await screen.findByRole('dialog', { name: 'Remove Lab 1?' }))
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Lab 1' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(removeHostAction).toHaveBeenCalledWith('lab-1'))
  })

  describe('with an SSH host', () => {
    const attic = sshHost('attic', connectedState, { username: 'rebroid', port: 2222 }, 'Attic')
    const attic2 = sshHost(
      'attic-2',
      { state: 'unreachable', reason: { code: 'connection-refused', message: 'The host refused the connection.' } },
      {},
      'Attic 2'
    )
    const select = (name: string) => fireEvent.click(within(row(name)).getByRole('checkbox'))

    const renderWithSsh = () => {
      serverHosts = [...hosts, attic, attic2]
      renderPage(true, serverHosts)
    }

    it('shows its kind and where Rebroid connects', () => {
      renderWithSsh()
      expect(row('Attic')).toHaveTextContent('SSH')
      expect(row('Attic')).toHaveTextContent('rebroid@attic.example.com:2222')
    })

    it('tries a host now, or reconnects one that is connected, from its row action', async () => {
      vi.mocked(reconnectHostsAction).mockResolvedValue(actionOk([actionOk(attic2)]))
      renderWithSsh()
      expect(within(row('Attic')).getByRole('button', { name: 'Reconnect Attic' })).toBeInTheDocument()
      fireEvent.click(within(row('Attic 2')).getByRole('button', { name: 'Try Attic 2 now' }))
      await waitFor(() => expect(reconnectHostsAction).toHaveBeenCalledWith(['attic-2']))
    })

    it('offers Reconnect for a selection only when it holds an SSH host, and leaves agents out', async () => {
      vi.mocked(reconnectHostsAction).mockResolvedValue(actionOk([actionOk(attic)]))
      renderWithSsh()
      select('Lab 1')
      expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
      select('Attic')
      fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
      await waitFor(() => expect(reconnectHostsAction).toHaveBeenCalledWith(['attic']))
      expect(reconnectHostsAction).toHaveBeenCalledOnce()
    })
  })

  it('asks before disabling the selected hosts and leaves the local host out', async () => {
    vi.mocked(setHostsEnabledAction).mockResolvedValue(
      actionOk([
        actionOk(agentHost('lab-1', { state: 'disabled' }, { name: 'Lab 1' })),
        actionError({ message: 'The host is busy.', code: 'conflict' })
      ])
    )
    // The list read again never answers, so the grid shows what each result put there.
    vi.mocked(getBff).mockReturnValue(new Promise(() => undefined))
    renderPage()
    for (const name of ['This server', 'Lab 1', 'Lab 2']) fireEvent.click(within(row(name)).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Disable 2 agents?')).toBeInTheDocument()
    expect(setHostsEnabledAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable' }))
    await waitFor(() => expect(row('Lab 1')).toHaveTextContent('Disabled'))
    expect(vi.mocked(setHostsEnabledAction).mock.calls).toEqual([[['lab-1', 'lab-2'], false]])
    expect(row('Lab 2')).toHaveTextContent('Unreachable')
    expect(within(row('Lab 1')).getByRole('checkbox')).not.toBeChecked()
    expect(within(row('Lab 2')).getByRole('checkbox')).toBeChecked()
  })
})

describe('adding a host', () => {
  const waiting = agentHost('lab-3', { state: 'not-enrolled', since: '2026-12-17T10:30:00Z' }, { name: 'Lab 3' })
  const created = (expiresAt?: string) =>
    actionOk({ host: waiting, enrolment: hostEnrolment(expiresAt), publicKey: null })
  const commandField = 'Run this on the host'
  const submitLabel = 'Add agent and copy'

  const open = async () => {
    const shown = screen.queryByRole('dialog')
    if (shown) return shown
    fireEvent.click(screen.getByRole('button', { name: 'Add agent' }))
    return screen.findByRole('dialog')
  }
  const submit = async (expiresAt?: string) => {
    vi.mocked(createHostAction).mockResolvedValue(created(expiresAt))
    const dialog = await open()
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Lab 3' } })
    fireEvent.change(within(dialog).getByLabelText(/^Rebroid address/), { target: { value: 'rebroid.example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: submitLabel }))
    return dialog
  }
  const current = (dialog: HTMLElement) =>
    within(dialog)
      .getAllByRole('listitem', { hidden: true })
      .find(item => item.hasAttribute('data-current'))
      ?.getAttribute('data-step')

  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'clipboard')
  })
  const stubClipboard = (writeText: () => Promise<void>) => {
    const write = vi.fn(writeText)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } })
    return write
  }

  const command = (dialog: HTMLElement) => within(dialog).getByRole('group', { name: commandField })
  /** The same field shows the command before there is a token, so wait for the one that has it. */
  const issued = (dialog: HTMLElement) => waitFor(() => expect(command(dialog).textContent).toContain('example-token'))

  it('shows and copies how to run the agent as soon as the dialog opens', async () => {
    const write = stubClipboard(() => Promise.resolve())
    renderPage()
    const dialog = await open()
    expect(command(dialog)).toHaveProperty('textContent', agentCommand.command)
    fireEvent.click(within(dialog).getByRole('button', { name: `Copy ${commandField}` }))
    await waitFor(() => expect(write).toHaveBeenLastCalledWith(agentCommand.command))

    fireEvent.click(within(dialog).getByRole('radio', { name: 'Compose' }))
    expect(command(dialog)).toHaveProperty('textContent', agentCommand.compose)
    expect(dialog).toHaveTextContent('Save as compose.yaml and run docker compose up -d.')
    expect(createHostAction).not.toHaveBeenCalled()
  })

  it('copies the command of the added host', async () => {
    const write = stubClipboard(() => Promise.resolve())
    renderPage()
    await issued(await submit())
    expect(write).toHaveBeenCalledExactlyOnceWith(hostEnrolment().command)
  })

  it('copies and keeps showing the Compose file when that was chosen', async () => {
    const write = stubClipboard(() => Promise.resolve())
    renderPage()
    fireEvent.click(within(await open()).getByRole('radio', { name: 'Compose' }))
    const dialog = await submit()
    await issued(dialog)
    expect(write).toHaveBeenCalledExactlyOnceWith(hostEnrolment().compose)
    expect(command(dialog)).toHaveProperty('textContent', hostEnrolment().compose)
  })

  it('still shows the command when the browser refuses the clipboard', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')))
    renderPage()
    const dialog = await submit()
    await issued(dialog)
    expect(command(dialog)).toHaveProperty('textContent', hostEnrolment().command)
  })

  it('asks for the name and starts with the address of this page', async () => {
    vi.stubGlobal('location', Object.assign(new URL('https://rebroid.example.com/admin/hosts'), {}))
    renderPage()
    const dialog = await open()
    expect(current(dialog)).toBe('details')
    expect(within(dialog).getByText('Step 1 of 2: Details')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Rebroid address/)).toHaveValue('https://rebroid.example.com')
    expect(within(dialog).getByRole('button', { name: submitLabel })).toBeDisabled()
  })

  it('leaves the address empty when the page is open on loopback', async () => {
    renderPage()
    expect(within(await open()).getByLabelText(/^Rebroid address/)).toHaveValue('')
  })

  it('saves the host and then shows its command until the agent connects', async () => {
    serverHosts = [...hosts, waiting]
    renderPage()
    const dialog = await submit()
    await issued(dialog)
    expect(createHostAction).toHaveBeenCalledWith({
      kind: 'agent',
      name: 'Lab 3',
      address: 'rebroid.example.com',
      virtualMachines: true,
      docker: false
    })
    expect(command(dialog)).toHaveProperty('textContent', hostEnrolment().command)
    expect(current(dialog)).toBe('agent')
    expect(within(dialog).getByRole('button', { name: `Copy ${commandField}` })).toBeInTheDocument()
    expect(dialog).toHaveTextContent('Works once, until')
    expect(dialog).toHaveTextContent('Waiting for the agent to connect.')
  })

  it('says which host connected and from where, and opens its page', async () => {
    serverHosts = [...hosts, agentHost('lab-3', connectedState, { name: 'Lab 3' })]
    renderPage()
    const dialog = await submit()
    expect(await within(dialog).findByText('kvm1 is connected from 192.0.2.10.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('group', { name: commandField })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(push).toHaveBeenCalledWith('/admin/hosts/lab-3')
  })

  it('replaces an expired command with a new one', async () => {
    serverHosts = [...hosts, waiting]
    vi.mocked(enrolHostAction).mockResolvedValue(actionOk({ ...hostEnrolment(), command: 'docker run second' }))
    renderPage()
    const dialog = await submit(new Date(Date.now() - 1000).toISOString())
    expect(await within(dialog).findByText('The command has expired.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('group', { name: commandField })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'New enrolment command' }))
    expect(await within(dialog).findByRole('group', { name: commandField })).toHaveProperty(
      'textContent',
      'docker run second'
    )
    expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-3', address: 'rebroid.example.com', docker: false })
  })

  it('shows the command with the Docker socket once Docker is chosen, and asks for it', async () => {
    serverHosts = [...hosts, waiting]
    vi.mocked(enrolHostAction).mockResolvedValue(actionOk(hostEnrolment()))
    renderPage()
    const box = (shown: HTMLElement) => within(shown).getByRole('checkbox', { name: 'Docker' })
    const opened = await open()
    expect(box(opened)).not.toBeChecked()
    expect(opened).toHaveTextContent('Containers, images, networks and volumes, through the Docker socket.')
    fireEvent.click(box(opened))
    expect(command(opened)).toHaveProperty('textContent', dockerAgentCommand.command)
    fireEvent.click(within(opened).getByRole('radio', { name: 'Compose' }))
    expect(command(opened)).toHaveProperty('textContent', dockerAgentCommand.compose)
    fireEvent.click(box(opened))
    expect(command(opened)).toHaveProperty('textContent', agentCommand.compose)
    fireEvent.click(box(opened))

    const dialog = await submit(new Date(Date.now() - 1000).toISOString())
    fireEvent.click(await within(dialog).findByRole('button', { name: 'New enrolment command' }))
    await issued(dialog)
    expect(createHostAction).toHaveBeenCalledWith(expect.objectContaining({ kind: 'agent', docker: true }))
    expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-3', address: 'rebroid.example.com', docker: true })
  })

  it('adds an agent for Docker alone, and none for nothing', async () => {
    serverHosts = [...hosts, waiting]
    renderPage()
    const opened = await open()
    const machines = within(opened).getByRole('checkbox', { name: 'Virtual machines' })
    expect(machines).toBeChecked()
    fireEvent.change(within(opened).getByLabelText(/^Name/), { target: { value: 'Lab 3' } })
    fireEvent.change(within(opened).getByLabelText(/^Rebroid address/), { target: { value: 'rebroid.example.com' } })
    fireEvent.click(machines)
    expect(opened).toHaveTextContent('Choose at least one')
    expect(opened).not.toHaveTextContent('as root')
    expect(within(opened).queryByRole('group', { name: commandField })).toBeNull()
    expect(within(opened).getByRole('button', { name: submitLabel })).toBeDisabled()

    fireEvent.click(within(opened).getByRole('checkbox', { name: 'Docker' }))
    expect(command(opened)).toHaveProperty('textContent', agentCommands.docker.command)
    expect(command(opened)).not.toHaveTextContent('libvirt')
    await issued(await submit())
    expect(createHostAction).toHaveBeenCalledWith(expect.objectContaining({ virtualMachines: false, docker: true }))
  })

  it('offers no Docker while it is off', async () => {
    renderPage(true, hosts, false)
    const dialog = await submit()
    expect(within(dialog).queryByRole('checkbox', { name: 'Docker' })).toBeNull()
    await issued(dialog)
    expect(createHostAction).toHaveBeenCalledWith(expect.objectContaining({ docker: false }))
  })

  it('drops the command when it closes and starts empty again', async () => {
    serverHosts = [...hosts, waiting]
    renderPage()
    const dialog = await submit()
    await issued(dialog)
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.body.innerHTML).not.toContain('example-token')
    const again = await open()
    expect(command(again)).toHaveProperty('textContent', agentCommand.command)
    expect(within(again).getByLabelText(/^Name/)).toHaveValue('')
  })

  it('keeps the form open with the failure when the host is refused', async () => {
    renderPage()
    vi.mocked(createHostAction).mockResolvedValue(
      actionError({ message: 'A host named Lab 3 already exists.', code: 'conflict' })
    )
    const dialog = await open()
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Lab 3' } })
    fireEvent.change(within(dialog).getByLabelText(/^Rebroid address/), { target: { value: 'rebroid.example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: submitLabel }))
    await within(dialog).findByText('A host named Lab 3 already exists.')
    expect(current(dialog)).toBe('details')
  })
})
