import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { createHostAction, reconnectHostAction } from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { agentCommands, connectedState, hostKey, localHost, sshHost } from './host-fixtures'
import { HostsPageClient } from './hosts-page-client'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const push = vi.fn()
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

  it('offers an agent first and says what SSH costs', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Add agent' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('radio', { name: /^Agent/ })).toBeChecked()
    expect(within(dialog).getByRole('radio', { name: /^SSH/ })).not.toBeChecked()
    const ssh = within(dialog).getByRole('radio', { name: /^SSH/ })
    expect(within(ssh).getByText('Not recommended')).toBeInTheDocument()
    expect(ssh).toHaveTextContent('Virtual machines only. Consoles are slow, because they have no video.')
    expect(within(dialog).queryByLabelText(/^User/)).toBeNull()
  })

  it('asks for the SSH details and keeps the submit disabled until they are filled', async () => {
    renderPage()
    const dialog = await chooseSsh()
    expect(current(dialog)).toBe('details')
    expect(within(dialog).getByText('Step 1 of 3: Details')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText(/^Rebroid address/)).toBeNull()
    expect(within(dialog).queryByRole('group', { name: 'Run this on the host' })).toBeNull()
    const docker = within(dialog).getByRole('checkbox', { name: 'Docker' })
    expect(docker).not.toBeChecked()
    expect(docker).toHaveAttribute('aria-disabled', 'true')
    expect(within(dialog).getByText('Needs an agent')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Port/)).toHaveValue(22)
    expect(within(dialog).getByRole('button', { name: 'Add agent' })).toBeDisabled()
    fireEvent.click(within(dialog).getByText('Advanced'))
    expect(within(dialog).getByLabelText('Expected host key fingerprint')).toBeInTheDocument()
  })

  it('leaves an empty port to its default and names a refused one', async () => {
    vi.mocked(createHostAction).mockResolvedValue(
      actionError({ message: 'Invalid', code: 'validation', fieldErrors: { port: ['Enter a smaller value.'] } })
    )
    renderPage()
    const dialog = await fill()
    const port = within(dialog).getByLabelText(/^Port/)
    fireEvent.change(port, { target: { value: '' } })
    submit(dialog)
    await waitFor(() => expect(createHostAction).toHaveBeenCalled())
    expect(vi.mocked(createHostAction).mock.calls[0][0]).not.toHaveProperty('port')
    expect(await within(dialog).findByText('Enter a port from 1 to 65535.')).toBeInTheDocument()
  })

  it('sends the details, then says where the key goes and gives one command for the host', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    serverHosts = [...hosts, sshHost('lab-3', { state: 'connecting' }, {}, 'Lab 3')]
    renderPage()
    const dialog = await fill()
    submit(dialog)

    await within(dialog).findByText('Authorize Rebroid on Lab 3')
    expect(createHostAction).toHaveBeenCalledWith({
      kind: 'ssh',
      name: 'Lab 3',
      address: 'lab-3.example.com',
      port: 22,
      username: 'root'
    })
    expect(current(dialog)).toBe('authorize')
    expect(dialog).toHaveTextContent('SSH key authentication')
    expect(dialog).toHaveTextContent('~root/.ssh/authorized_keys')
    const command = within(dialog).getByLabelText('Run this on the host as root')
    expect(command.textContent).toContain('mkdir -p ~/.ssh && chmod 700 ~/.ssh')
    expect(command.textContent).toContain('grep -qxF --')
    expect(command.textContent).toContain(hostKey.authorizedKey)
    expect(within(dialog).getByRole('button', { name: 'Copy Run this on the host as root' })).toBeInTheDocument()
    // The raw line, the public key and the sshd block stay behind their disclosures.
    expect(within(dialog).getByLabelText('authorized_keys line')).toHaveProperty('textContent', hostKey.authorizedKey)
    expect(within(dialog).getByLabelText('sshd_config block')).toHaveProperty(
      'textContent',
      hostKey.suggestedSshdConfig
    )
    expect(within(dialog).getByText('Restrict this account further (optional)')).toBeInTheDocument()
  })

  it('puts the from addresses into the line and the command', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    renderPage()
    const dialog = await fill()
    submit(dialog)
    const from = await within(dialog).findByLabelText('Restrict by address')
    fireEvent.change(from, { target: { value: '10.0.0.5 192.0.2.0/24' } })
    const line = hostKey.authorizedKey.replace('command=', 'from="10.0.0.5,192.0.2.0/24",command=')
    expect(within(dialog).getByLabelText('authorized_keys line')).toHaveProperty('textContent', line)
    expect(within(dialog).getByLabelText('Run this on the host as root')).toHaveTextContent(line)
  })

  it('names a refused address at the field and offers no line without it', async () => {
    vi.mocked(createHostAction).mockResolvedValue(actionOk(created))
    renderPage()
    const dialog = await fill()
    submit(dialog)
    const from = await within(dialog).findByLabelText('Restrict by address')
    fireEvent.change(from, { target: { value: '10.0.0.5,"' } })
    expect(from).toHaveAccessibleDescription(/addresses/i)
    expect(from).toBeInvalid()
    expect(within(dialog).queryByLabelText('Run this on the host as root')).toBeNull()
    expect(within(dialog).queryByLabelText('authorized_keys line')).toBeNull()

    fireEvent.change(from, { target: { value: '' } })
    expect(within(dialog).getByLabelText('authorized_keys line')).toHaveProperty('textContent', hostKey.authorizedKey)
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
    await within(dialog).findByText('Lab 3 is connected.')
    expect(current(dialog)).toBe('connect')
    expect(within(dialog).queryByRole('button', { name: 'Try now' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(push).toHaveBeenCalledWith('/admin/hosts/lab-3')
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
