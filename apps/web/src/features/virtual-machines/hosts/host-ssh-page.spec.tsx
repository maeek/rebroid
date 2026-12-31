import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import {
  acceptHostKeyAction,
  enrolHostAction,
  reconnectHostAction,
  rekeyHostAction,
  updateHostAction
} from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { agentHost, connectedState, hostEnrolment, hostKey, localHost, sshHost } from './host-fixtures'
import { HostPageClient, type HostView } from './host-page-client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const refresh = vi.fn()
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
      view={view}
    />
  )
}
const renderHost = (host: VirtualMachineHost) => render(page(host, 'settings'), { wrapper: QueryClientWrapper })
const renderOverview = (host: VirtualMachineHost, consoles?: HostConsoleStates) =>
  render(page(host, 'overview', consoles), { wrapper: QueryClientWrapper })

const connection = () => screen.getByRole('region', { name: /cannot reach|Connecting to|is turned off/ })
const sections = () => screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)

describe('a connected SSH host', () => {
  const lab = sshHost('lab-1', connectedState, { keyAuthorized: true }, 'Lab 1')

  it('shows its console channel on the overview', () => {
    renderOverview(lab, { 'lab-1': { session: 'open', failure: null } })
    const overview = screen.getByRole('region', { name: 'Overview' })
    expect(overview).toHaveTextContent('Console channelOpen')
    expect(overview).not.toHaveTextContent('Agent version')
    expect(screen.getByText('SSH')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('reads no console channel for a host with an agent', async () => {
    renderOverview(agentHost('lab-1', connectedState))
    await waitFor(() => expect(getBff).toHaveBeenCalled())
    expect(getBff).not.toHaveBeenCalledWith(expect.stringContaining('/host-consoles'), expect.anything())
    expect(screen.getByRole('region', { name: 'Overview' })).not.toHaveTextContent('Console channel')
  })

  it('has the access key under Connection and no agent section', () => {
    renderHost(lab)
    expect(sections()).toEqual(['Connection', 'Features', 'Danger zone'])
    expect(within(screen.getByRole('region', { name: 'Connection' })).getByText('Access key')).toBeInTheDocument()
  })

  it('saves only the fields that changed', async () => {
    vi.mocked(updateHostAction).mockImplementation(() => {
      served = [localHost, sshHost('lab-1', connectedState, { port: 2222, username: 'rebroid' }, 'Lab 1')]
      return Promise.resolve(actionOk(served[1]))
    })
    renderHost(lab)
    fireEvent.change(screen.getByLabelText('Port'), { target: { value: '2222' } })
    fireEvent.change(screen.getByLabelText('User'), { target: { value: 'rebroid' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(updateHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', port: 2222, username: 'rebroid' })
    )
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull())
  })

  it('keeps the edits and shows the field error when the orchestrator refuses a field', async () => {
    vi.mocked(updateHostAction).mockResolvedValue(
      actionError({
        message: 'Invalid',
        code: 'validation',
        fieldErrors: { address: ['Enter a host name or address.'] }
      })
    )
    renderHost(sshHost('lab-1', connectedState, {}, 'Lab 1'))
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'bad' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Enter a host name or address.')).toBeInTheDocument()
    expect(screen.getByLabelText('Address')).toHaveValue('bad')
  })

  it('says which ports a host may have when one is refused', async () => {
    vi.mocked(updateHostAction).mockResolvedValue(
      actionError({ message: 'Invalid', code: 'validation', fieldErrors: { port: ['Enter a larger value.'] } })
    )
    renderHost(sshHost('lab-1', connectedState, {}, 'Lab 1'))
    fireEvent.change(screen.getByLabelText('Port'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Enter a port from 1 to 65535.')).toBeInTheDocument()
  })

  it('never reads or shows the key of an authorized host', async () => {
    renderHost(sshHost('lab-1', connectedState, { keyAuthorized: true }, 'Lab 1'))
    expect(screen.getByText(/Rebroid does not show it again/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show setup' })).toBeNull()
    expect(screen.queryByLabelText('Public key')).toBeNull()
    await waitFor(() => expect(getBff).toHaveBeenCalled())
    expect(vi.mocked(getBff).mock.calls.some(([url]) => String(url).includes('/public-key'))).toBe(false)
  })

  it('keeps the key of a host that has not connected yet collapsed and reads it only when shown', async () => {
    renderHost(sshHost('lab-1', { state: 'connecting' }, {}, 'Lab 1'))
    expect(screen.queryByLabelText('Public key')).toBeNull()
    expect(vi.mocked(getBff).mock.calls.some(([url]) => String(url).includes('/public-key'))).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Show setup' }))
    expect(await screen.findByLabelText('Public key')).toHaveProperty('textContent', hostKey.publicKey)
    expect(screen.getByText('How the connection is secured')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByLabelText('Public key')).toBeNull()
  })

  it('re-keys behind a confirmation, shows the new key from the response and never reads it back', async () => {
    vi.mocked(rekeyHostAction).mockResolvedValue(actionOk({ ...hostKey, pending: true }))
    const view = renderHost(sshHost('lab-1', connectedState, { keyAuthorized: true }, 'Lab 1'))
    fireEvent.click(screen.getByRole('button', { name: 'Re-key' }))
    const dialog = await screen.findByRole('dialog', { name: 'Re-key Lab 1?' })
    expect(dialog).toHaveTextContent('The old key remains active until the new one works.')
    expect(rekeyHostAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Re-key' }))
    await waitFor(() => expect(rekeyHostAction).toHaveBeenCalledWith('lab-1'))
    expect(await screen.findByText('Shown only on this page')).toBeInTheDocument()
    expect(screen.getByLabelText('Public key')).toHaveProperty('textContent', hostKey.publicKey)
    expect(screen.getByText(/Rebroid keeps using the old key until the new one works/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Restrict by address'), { target: { value: '10.0.0.5, 192.0.2.0/24' } })
    expect(screen.getByLabelText('authorized_keys line')).toHaveProperty(
      'textContent',
      hostKey.authorizedKey.replace('command=', 'from="10.0.0.5,192.0.2.0/24",command=')
    )
    expect(vi.mocked(getBff).mock.calls.some(([url]) => String(url).includes('/public-key'))).toBe(false)

    view.unmount()
    renderHost(sshHost('lab-1', connectedState, { keyAuthorized: true }, 'Lab 1'))
    expect(screen.queryByLabelText('Public key')).toBeNull()
  })
})

describe('SSH host states', () => {
  it('explains an unreachable host with its reason', () => {
    renderOverview(
      sshHost('lab-2', {
        state: 'unreachable',
        since: '2026-12-17T10:00:00Z',
        reason: { code: 'connect-timeout', message: 'Connecting to the host timed out.' }
      }),
      {
        'lab-2': { session: 'idle', failure: { reason: 'console_forwarding_refused', at: '2026-12-17T10:00:00Z' } }
      }
    )
    expect(connection()).toHaveTextContent('did not answer within 10 seconds')
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent('The host refused the console channel.')
  })

  describe('with a changed host key', () => {
    const changed = sshHost(
      'lab-2',
      { state: 'host-key-changed', reason: { code: 'host-key-changed', message: "The host's key changed." } },
      { pinnedFingerprint: 'SHA256:old', presentedFingerprint: 'SHA256:new' },
      'Lab 2'
    )

    it('shows both fingerprints and accepts the presented one only after a confirmation', async () => {
      vi.mocked(acceptHostKeyAction).mockResolvedValue(actionOk(sshHost('lab-2', connectedState, {}, 'Lab 2')))
      renderHost(changed)
      const notice = screen.getByRole('alert')
      expect(notice).toHaveTextContent('The host key changed')
      expect(notice).toHaveTextContent('SHA256:old')
      expect(notice).toHaveTextContent('SHA256:new')

      fireEvent.click(within(notice).getByRole('button', { name: 'Accept new key' }))
      const dialog = await screen.findByRole('dialog', { name: 'Accept the new key of Lab 2?' })
      expect(acceptHostKeyAction).not.toHaveBeenCalled()
      fireEvent.click(within(dialog).getByRole('button', { name: 'Accept new key' }))
      await waitFor(() =>
        expect(acceptHostKeyAction).toHaveBeenCalledWith({ hostId: 'lab-2', fingerprint: 'SHA256:new' })
      )
    })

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

  describe('with a private key that cannot be opened', () => {
    const locked = sshHost(
      'lab-2',
      {
        state: 'unreachable',
        reason: { code: 'key_unavailable', message: "The host's private key cannot be opened." }
      },
      {},
      'Lab 2'
    )

    it('offers Generate new key and runs it', async () => {
      vi.mocked(rekeyHostAction).mockResolvedValue(actionOk({ ...hostKey, pending: true }))
      renderHost(locked)
      const notice = screen
        .getAllByRole('status')
        .find(item => item.textContent?.includes('Generate new key')) as HTMLElement
      expect(notice).toHaveTextContent("The host's private key cannot be opened")
      fireEvent.click(within(notice).getByRole('button', { name: 'Generate new key' }))
      await waitFor(() => expect(rekeyHostAction).toHaveBeenCalledWith('lab-2'))
    })

    it('shows the keyring failure when the new key cannot be stored', async () => {
      vi.mocked(rekeyHostAction).mockResolvedValue(
        actionError({
          message: 'The encryption keyring is unavailable, so a host key cannot be stored.',
          code: 'upstream_unavailable',
          status: 503
        })
      )
      renderHost(locked)
      fireEvent.click(screen.getByRole('button', { name: 'Generate new key' }))
      expect(
        await screen.findByText('The encryption keyring is unavailable, so a host key cannot be stored.')
      ).toBeInTheDocument()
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

  it('says a key the host has not accepted is the thing to fix, and what Rebroid does meanwhile', () => {
    renderOverview(unreachable('authentication-failed', { username: 'rebroid' }))
    expect(stageStatuses()).toEqual({ reach: 'done', hostKey: 'done', signIn: 'failed', libvirt: 'pending' })
    const status = connection()
    expect(status).toHaveTextContent("did not accept Rebroid's key for rebroid")
    expect(status).toHaveTextContent("Add Rebroid's key to the host")
    expect(status).toHaveTextContent('retries by itself')
    expect(within(status).getByRole('button', { name: 'Try now' })).toBeInTheDocument()
  })

  it('fails the first stage for a refused connection and a timeout', () => {
    renderOverview(unreachable('connection-refused'))
    expect(stageStatuses()).toEqual({ reach: 'failed', hostKey: 'pending', signIn: 'pending', libvirt: 'pending' })
    expect(connection()).toHaveTextContent('Nothing accepted the connection on lab-2.example.com:22')
  })

  it('shows the first stage in progress while connecting', () => {
    renderOverview(sshHost('lab-4', { state: 'connecting' }))
    expect(stageStatuses()).toEqual({ reach: 'active', hostKey: 'pending', signIn: 'pending', libvirt: 'pending' })
    expect(connection()).toHaveTextContent('Rebroid is connecting now.')
    expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull()
  })

  it('fails the host key stage for a changed key without offering Try now', () => {
    renderOverview(
      sshHost(
        'lab-2',
        { state: 'host-key-changed', reason: { code: 'host-key-changed', message: 'x' } },
        { pinnedFingerprint: 'SHA256:old', presentedFingerprint: 'SHA256:new' }
      )
    )
    expect(stageStatuses()).toEqual({ reach: 'done', hostKey: 'failed', signIn: 'pending', libvirt: 'pending' })
    expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull()
  })

  it('fails the libvirt stage for an unsupported host', () => {
    renderOverview(sshHost('lab-2', { state: 'unsupported', reason: { code: 'version-unsupported', message: 'x' } }))
    expect(stageStatuses()).toEqual({ reach: 'done', hostKey: 'done', signIn: 'done', libvirt: 'failed' })
    expect(connection()).toHaveTextContent('older than Rebroid supports')
  })

  it('offers to enable a disabled host and has no Try now', () => {
    renderOverview(sshHost('lab-5', { state: 'disabled' }))
    expect(sections()).toEqual(['lab-5 is turned off'])
    expect(screen.getByRole('button', { name: 'Enable' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull()
  })

  it('shows no checklist for a connected host', () => {
    renderOverview(sshHost('lab-1', connectedState))
    expect(screen.queryByRole('list', { name: 'Connection progress' })).toBeNull()
  })

  it('tries now and puts the answer into the page', async () => {
    const waiting = unreachable('authentication-failed')
    vi.mocked(reconnectHostAction).mockImplementation(() => {
      served = [localHost, sshHost('lab-2', connectedState, {}, 'Lab 2')]
      return Promise.resolve(actionOk(served[1]))
    })
    renderOverview(waiting)
    fireEvent.click(screen.getByRole('button', { name: 'Try now' }))
    await waitFor(() => expect(reconnectHostAction).toHaveBeenCalledWith('lab-2'))
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Connection progress' })).toBeNull())
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent('kvm1')
  })

  it('shows the attempt as connecting while Try now runs', async () => {
    let finish: (value: Awaited<ReturnType<typeof reconnectHostAction>>) => void = () => undefined
    vi.mocked(reconnectHostAction).mockImplementation(() => new Promise(resolve => (finish = resolve)))
    renderOverview(unreachable('connect-timeout'))
    fireEvent.click(screen.getByRole('button', { name: 'Try now' }))
    const progress = await screen.findByRole('list', { name: 'Connection progress' })
    await waitFor(() => expect(progress).toHaveTextContent('Reach the host over SSH: in progress'))
    expect(screen.getByRole('heading', { name: /Connecting to/ })).toBeInTheDocument()
    expect(progress).not.toHaveTextContent('did not answer')
    finish(actionOk(unreachable('connect-timeout')))
    expect(await screen.findByRole('heading', { name: /cannot reach/ })).toBeInTheDocument()
  })

  it('reads the page again once the host connects', async () => {
    vi.mocked(reconnectHostAction).mockImplementation(() => {
      served = [localHost, sshHost('lab-2', connectedState, {}, 'Lab 2')]
      return Promise.resolve(actionOk(served[1]))
    })
    renderOverview(unreachable('authentication-failed'))
    fireEvent.click(screen.getByRole('button', { name: 'Try now' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('names the host user in the access key section and gives the command', async () => {
    renderHost(unreachable('authentication-failed', { username: 'rebroid' }))
    const section = screen.getByRole('region', { name: 'Connection' })
    expect(section).toHaveTextContent('authorized_keys file of rebroid')
    fireEvent.click(screen.getByRole('button', { name: 'Show setup' }))
    expect(await screen.findByLabelText('Run this on the host as rebroid')).toBeInTheDocument()
    expect(screen.getByLabelText('authorized_keys line')).toBeInTheDocument()
  })
})

describe('switching an SSH host to an agent', () => {
  const lab = sshHost('lab-1', connectedState, { keyAuthorized: true }, 'Lab 1')
  const commandField = 'Run this on the host'
  const openDialog = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Switch to an agent' }))
    return screen.findByRole('dialog', { name: 'Switch Lab 1 to an agent' })
  }
  const createCommand = (dialog: HTMLElement) => {
    fireEvent.change(within(dialog).getByLabelText(/^Rebroid address/), { target: { value: 'rebroid.example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create command' }))
  }

  const features = () => screen.getByRole('region', { name: 'Features' })

  it('says what works over SSH and what an agent would add', () => {
    renderHost(lab)
    expect(features()).toHaveTextContent('An agent adds the rest.')
    expect(features()).toHaveTextContent(
      /Virtual machines.*Available.*Docker.*Needs an agent.*Usage over time.*Needs an agent/
    )
    expect(within(features()).queryByRole('switch')).toBeNull()
  })

  it('leaves Docker out while it is off in Rebroid', () => {
    render(page(lab, 'settings', undefined, false), { wrapper: QueryClientWrapper })
    expect(features()).toHaveTextContent('Usage over time')
    expect(features()).not.toHaveTextContent('Docker')
  })

  it('says nothing of it for a host with an agent', () => {
    renderHost(agentHost('lab-1', connectedState))
    expect(screen.queryByText('Needs an agent')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Switch to an agent' })).toBeNull()
  })

  it('gives the command and waits while the host is still on SSH, also after SSH reconnects', async () => {
    vi.mocked(enrolHostAction).mockImplementation(() => {
      served = [localHost, { ...lab, state: { ...connectedState, since: '2026-12-17T11:00:00Z' } }]
      return Promise.resolve(actionOk(hostEnrolment()))
    })
    renderHost(lab)
    const dialog = await openDialog()
    expect(dialog).toHaveTextContent('SSH remains active until the agent connects.')
    createCommand(dialog)
    expect(await within(dialog).findByLabelText(commandField)).toHaveProperty('textContent', hostEnrolment().command)
    expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', address: 'rebroid.example.com', docker: false })
    const reads = () => vi.mocked(getBff).mock.calls.filter(([url]) => String(url).endsWith('/hosts')).length
    const before = reads()
    await waitFor(() => expect(reads()).toBeGreaterThan(before), { timeout: 5000 })
    expect(dialog).toHaveTextContent('Waiting for the agent to connect.')
  })

  it('asks for Docker when it is chosen', async () => {
    vi.mocked(enrolHostAction).mockResolvedValue(actionOk(hostEnrolment()))
    renderHost(lab)
    const dialog = await openDialog()
    const box = within(dialog).getByRole('checkbox', { name: 'Docker' })
    expect(box).not.toBeChecked()
    // The agent takes the machines over, so they are no choice.
    expect(within(dialog).getByRole('checkbox', { name: 'Virtual machines' })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(box)
    createCommand(dialog)
    await waitFor(() =>
      expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', address: 'rebroid.example.com', docker: true })
    )
  })

  it('offers no Docker while it is off', async () => {
    vi.mocked(enrolHostAction).mockResolvedValue(actionOk(hostEnrolment()))
    render(page(lab, 'settings', undefined, false), { wrapper: QueryClientWrapper })
    const dialog = await openDialog()
    expect(within(dialog).queryByRole('checkbox', { name: 'Docker' })).toBeNull()
    createCommand(dialog)
    await waitFor(() =>
      expect(enrolHostAction).toHaveBeenCalledWith({ hostId: 'lab-1', address: 'rebroid.example.com', docker: false })
    )
  })

  it('shows the agent once it took the host over, and the page becomes one of an agent host', async () => {
    vi.mocked(enrolHostAction).mockImplementation(() => {
      served = [localHost, agentHost('lab-1', connectedState, { name: 'Lab 1' })]
      return Promise.resolve(actionOk(hostEnrolment()))
    })
    renderHost(lab)
    const dialog = await openDialog()
    createCommand(dialog)
    expect(
      await within(dialog).findByText('kvm1 is connected from 192.0.2.10.', undefined, { timeout: 5000 })
    ).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('region', { name: 'Agent' })).toBeInTheDocument()
    expect(screen.queryByText('Needs an agent')).toBeNull()
  })

  it('keeps the form open with a refused address', async () => {
    vi.mocked(enrolHostAction).mockResolvedValue(
      actionError({ message: 'Invalid', code: 'validation', fieldErrors: { address: ['Enter a host name.'] } })
    )
    renderHost(lab)
    const dialog = await openDialog()
    createCommand(dialog)
    expect(await within(dialog).findByText('Enter a host name.')).toBeInTheDocument()
  })

  it('speaks Polish', () => {
    renderWithLocale(page(lab, 'settings'), 'pl', { wrapper: QueryClientWrapper })
    expect(screen.getByRole('button', { name: 'Przełącz na agenta' })).toBeInTheDocument()
    expect(sections()).toEqual(['Połączenie', 'Funkcje', 'Strefa zagrożenia'])
  })
})
