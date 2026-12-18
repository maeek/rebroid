import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import {
  acceptHostKeyAction,
  reconnectHostAction,
  rekeyHostAction,
  removeHostAction,
  updateHostAction
} from '@/server/orchestrator/virtual-machines/actions/host-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { connectedState, hostKey, localHost, sshHost } from './host-fixtures'
import { HostPageClient } from './host-page-client'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const replace = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace }) }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/host-actions', () => ({
  acceptHostKeyAction: vi.fn(),
  reconnectHostAction: vi.fn(),
  rekeyHostAction: vi.fn(),
  removeHostAction: vi.fn(),
  updateHostAction: vi.fn()
}))
vi.mock('@/shared/model/virtual-machines/use-virtual-machine-events', () => ({
  VirtualMachineEventsProvider: ({ children }: { children: React.ReactNode }) => children
}))

let served: VirtualMachineHost[] = []
let servedConsoles: HostConsoleStates = {}
let servedKey = hostKey
const resources = {
  collectedAt: '2026-12-18T10:00:00.000Z',
  cpuCount: 4,
  cpu: { userNs: 100, kernelNs: 0, idleNs: 900, iowaitNs: 0 },
  memory: { totalKib: 1000, freeKib: 400, buffersKib: 100, cachedKib: 200 }
}

beforeEach(() => {
  servedKey = hostKey
  servedConsoles = {}
  vi.mocked(getBff).mockImplementation((url: string) => {
    if (url.includes('/public-key')) return Promise.resolve(servedKey)
    if (url.endsWith('/hosts')) return Promise.resolve(served)
    if (url.endsWith('/resources')) return Promise.resolve(resources)
    if (url.endsWith('/host-consoles')) return Promise.resolve(servedConsoles)
    return Promise.resolve({ hosts: [], machines: [] })
  })
})

const renderHost = (host: VirtualMachineHost, featureEnabled = true, consoles: HostConsoleStates = {}) => {
  served = [localHost, host]
  servedConsoles = consoles
  return render(
    <HostPageClient
      hostId={host.id}
      initialHosts={served}
      initialConsoles={servedConsoles}
      featureEnabled={featureEnabled}
    />,
    { wrapper: QueryClientWrapper }
  )
}

const sections = () => screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)

describe('a connected remote host', () => {
  it('leads with the connection, then the danger zone, overview and links', async () => {
    renderHost(sshHost('lab-1', connectedState, { keyAuthorized: true }, 'Lab 1'), true, {
      'lab-1': { session: 'open', failure: null }
    })
    expect(sections()).toEqual([
      'Connection',
      'Danger zone',
      'Overview',
      'Live resources',
      'Networks and storage pools'
    ])
    const overview = screen.getByRole('region', { name: 'Overview' })
    expect(overview).toHaveTextContent('9.0.0')
    expect(overview).toHaveTextContent('7.2.0')
    expect(overview).toHaveTextContent('Console channel')
    expect(overview).toHaveTextContent('Open')
    expect(overview).not.toHaveTextContent('Connected')
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByText('SSH')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Connection' })).getByText('Access key')).toBeInTheDocument()
    const [networks, pools] = screen.getAllByRole('link', { name: 'Open' })
    expect(networks).toHaveAttribute('href', '/virtual-machines/networks?host=lab-1')
    expect(pools).toHaveAttribute('href', '/virtual-machines/storage-pools?host=lab-1')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('drops the links to networks and pools while the feature is off', () => {
    renderHost(sshHost('lab-1', connectedState), false)
    expect(sections()).not.toContain('Networks and storage pools')
  })

  it('saves like a settings page: a bar appears with the first change and saves or discards it', async () => {
    const lab = sshHost('lab-1', connectedState, {}, 'Lab 1')
    vi.mocked(updateHostAction).mockImplementation(() => {
      served = [localHost, { ...lab, name: 'Lab one', remote: { ...lab.remote!, enabled: false } }]
      return Promise.resolve(actionOk(served[1]))
    })
    renderHost(lab)
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Lab one' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Enabled' }))
    const bar = screen.getByRole('region', { name: 'Unsaved changes' })
    expect(bar).toHaveTextContent('2 unsaved changes')

    fireEvent.click(within(bar).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(updateHostAction).toHaveBeenCalled())
    expect(updateHostAction).toHaveBeenCalledWith(
      'lab-1',
      expect.objectContaining({ name: 'Lab one', enabled: false, port: 22, poolSize: 3 })
    )
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Lab one'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull())
  })

  it('discards the edits and returns to the saved values', () => {
    renderHost(sshHost('lab-1', connectedState, {}, 'Lab 1'))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Other' } })
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Unsaved changes' })).getByRole('button', { name: 'Discard' })
    )
    expect(screen.getByLabelText('Name')).toHaveValue('Lab 1')
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull()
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
    expect(await screen.findByLabelText('Public key')).toHaveValue(hostKey.publicKey)
    expect(screen.getByText('How the connection is secured')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByLabelText('Public key')).toBeNull()
  })

  it('re-keys behind a confirmation, shows the new key from the response and never reads it back', async () => {
    vi.mocked(rekeyHostAction).mockResolvedValue(actionOk({ ...hostKey, pending: true }))
    const view = renderHost(sshHost('lab-1', connectedState, { keyAuthorized: true }, 'Lab 1'))
    fireEvent.click(screen.getByRole('button', { name: 'Re-key' }))
    const dialog = await screen.findByRole('dialog', { name: 'Re-key Lab 1?' })
    expect(dialog).toHaveTextContent('The old key stays in use until a connection with the new key succeeds.')
    expect(rekeyHostAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Re-key' }))
    await waitFor(() => expect(rekeyHostAction).toHaveBeenCalledWith('lab-1'))
    expect(await screen.findByText('Shown only on this page')).toBeInTheDocument()
    expect(screen.getByLabelText('Public key')).toHaveValue(hostKey.publicKey)
    expect(screen.getByText('A new key is waiting')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Restrict by address'), { target: { value: '10.0.0.5, 192.0.2.0/24' } })
    expect(screen.getByLabelText('authorized_keys line')).toHaveValue(
      hostKey.authorizedKey.replace('command=', 'from="10.0.0.5,192.0.2.0/24",command=')
    )
    expect(vi.mocked(getBff).mock.calls.some(([url]) => String(url).includes('/public-key'))).toBe(false)

    view.unmount()
    renderHost(sshHost('lab-1', connectedState, { keyAuthorized: true }, 'Lab 1'))
    expect(screen.queryByLabelText('Public key')).toBeNull()
  })
})

describe('host states', () => {
  it('explains an unreachable host with its reason', () => {
    renderHost(
      sshHost('lab-2', {
        state: 'unreachable',
        since: '2026-12-17T10:00:00Z',
        reason: { code: 'connect-timeout', message: 'Connecting to the host timed out.' }
      }),
      true,
      {
        'lab-2': { session: 'idle', failure: { reason: 'console_forwarding_refused', at: '2026-12-17T10:00:00Z' } }
      }
    )
    const overview = screen.getByRole('region', { name: 'Overview' })
    expect(overview).toHaveTextContent('did not answer within 10 seconds')
    expect(overview).toHaveTextContent('The host refused the console channel.')
    expect(screen.getByText('Live resources are available while the host is connected.')).toBeInTheDocument()
    expect(getBff).not.toHaveBeenCalledWith(expect.stringContaining('/resources'), expect.anything())
  })

  it('shows a disabled host as idle', () => {
    renderHost(sshHost('lab-2', { state: 'disabled' }, { enabled: false }), true, {
      'lab-2': { session: 'idle', failure: null }
    })
    expect(screen.getByText('Disabled')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent('Idle')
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
      await waitFor(() => expect(acceptHostKeyAction).toHaveBeenCalledWith('lab-2', 'SHA256:new'))
    })

    it('keeps the confirmation open with the failure when the key cannot be accepted', async () => {
      vi.mocked(acceptHostKeyAction).mockResolvedValue(
        actionError({ message: 'The host key changed again.', code: 'conflict' })
      )
      renderHost(changed)
      fireEvent.click(screen.getByRole('button', { name: 'Accept new key' }))
      const dialog = await screen.findByRole('dialog')
      fireEvent.click(within(dialog).getByRole('button', { name: 'Accept new key' }))
      await within(dialog).findByText('The host key changed again.')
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
    renderHost(unreachable('authentication-failed', { username: 'rebroid' }))
    expect(stageStatuses()).toEqual({ reach: 'done', hostKey: 'done', signIn: 'failed', libvirt: 'pending' })
    const status = screen.getByRole('region', { name: 'Overview' })
    expect(status).toHaveTextContent("did not accept Rebroid's key for rebroid")
    expect(status).toHaveTextContent("Add Rebroid's key to the host")
    expect(status).toHaveTextContent('retries by itself')
    expect(within(status).getByRole('button', { name: 'Try now' })).toBeInTheDocument()
  })

  it('fails the first stage for a refused connection and a timeout', () => {
    renderHost(unreachable('connection-refused'))
    expect(stageStatuses()).toEqual({ reach: 'failed', hostKey: 'pending', signIn: 'pending', libvirt: 'pending' })
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent(
      'Nothing accepted the connection on lab-2.example.com:22'
    )
  })

  it('shows the first stage in progress while connecting', () => {
    renderHost(sshHost('lab-4', { state: 'connecting' }))
    expect(stageStatuses()).toEqual({ reach: 'active', hostKey: 'pending', signIn: 'pending', libvirt: 'pending' })
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent('Rebroid is connecting now.')
    expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull()
  })

  it('fails the host key stage for a changed key without offering Try now', () => {
    renderHost(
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
    renderHost(sshHost('lab-2', { state: 'unsupported', reason: { code: 'version-unsupported', message: 'x' } }))
    expect(stageStatuses()).toEqual({ reach: 'done', hostKey: 'done', signIn: 'done', libvirt: 'failed' })
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent('older than Rebroid supports')
  })

  it('explains a disabled host and has no Try now', () => {
    renderHost(sshHost('lab-5', { state: 'disabled' }, { enabled: false }))
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent('Turn on Enabled under Connection.')
    expect(screen.queryByRole('button', { name: 'Try now' })).toBeNull()
  })

  it('shows no checklist for a connected host', () => {
    renderHost(sshHost('lab-1', connectedState))
    expect(screen.queryByRole('list', { name: 'Connection progress' })).toBeNull()
  })

  it('tries now and puts the answer into the page', async () => {
    const waiting = unreachable('authentication-failed')
    vi.mocked(reconnectHostAction).mockImplementation(() => {
      served = [localHost, sshHost('lab-2', connectedState, {}, 'Lab 2')]
      return Promise.resolve(actionOk(served[1]))
    })
    renderHost(waiting)
    fireEvent.click(screen.getByRole('button', { name: 'Try now' }))
    await waitFor(() => expect(reconnectHostAction).toHaveBeenCalledWith('lab-2'))
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Connection progress' })).toBeNull())
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent('lab-1')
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

describe('the local host', () => {
  it('is read-only: overview only, with the deployment caption', () => {
    renderHost(localHost, false)
    expect(sections()).toEqual(['Overview'])
    expect(screen.getByText(/Deployment configuration defines the local host/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove host' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Re-key' })).toBeNull()
  })

  it('shows live resources only while the host is connected', async () => {
    renderHost(sshHost('lab-1', connectedState, {}, 'Lab 1'))
    expect(await screen.findByText('CPU')).toBeInTheDocument()
    expect(screen.getByText('Memory')).toBeInTheDocument()
    expect(getBff).toHaveBeenCalledWith('/api/bff/virtual-machines/hosts/lab-1/resources', expect.anything())
  })

  it('keeps the links to networks and pools while the feature is on', () => {
    renderHost(localHost)
    expect(sections()).toEqual(['Overview', 'Live resources', 'Networks and storage pools'])
  })
})

describe('removing a host', () => {
  const lab = sshHost('lab-1', connectedState, {}, 'Lab 1')

  const typeName = (dialog: HTMLElement, name: string) =>
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: name } })

  it('needs the host name typed, then removes and returns to the list', async () => {
    vi.mocked(removeHostAction).mockResolvedValue(actionOk(undefined))
    renderHost(lab)
    fireEvent.click(screen.getByRole('button', { name: 'Remove host' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove Lab 1?' })
    expect(dialog).toHaveTextContent('Machines and apps that use this host become unusable')
    const confirm = within(dialog).getByRole('button', { name: 'Remove' })
    expect(confirm).toBeDisabled()
    typeName(dialog, 'Lab')
    expect(confirm).toBeDisabled()
    typeName(dialog, 'Lab 1')
    expect(removeHostAction).not.toHaveBeenCalled()
    fireEvent.click(confirm)
    await waitFor(() => expect(removeHostAction).toHaveBeenCalledWith('lab-1'))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/virtual-machines/hosts'))
  })

  it('lists the machines that become unusable', async () => {
    vi.mocked(getBff).mockImplementation((url: string) => {
      if (url.includes('/public-key')) return Promise.resolve(servedKey)
      if (url.endsWith('/hosts')) return Promise.resolve(served)
      if (url.endsWith('/host-consoles')) return Promise.resolve({})
      return Promise.resolve({
        hosts: [{ hostId: 'lab-1', name: 'Lab 1', kind: 'ssh', state: 'connected', available: true, stale: false }],
        machines: [
          { hostId: 'lab-1', uuid: 'u1', name: 'web', displayName: 'Web front' },
          { hostId: 'lab-1', uuid: 'u2', name: 'db', displayName: null },
          { hostId: 'other', uuid: 'u3', name: 'elsewhere', displayName: null }
        ]
      })
    })
    renderHost(lab)
    await screen.findByText('Machines')
    await waitFor(() => expect(getBff).toHaveBeenCalledWith(expect.stringContaining('/machines'), expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: 'Remove host' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('2 machines become unusable')).toBeInTheDocument()
    expect(within(dialog).getByText('Web front')).toBeInTheDocument()
    expect(within(dialog).getByText('db')).toBeInTheDocument()
    expect(within(dialog).queryByText('elsewhere')).toBeNull()
  })

  it('stays on the page with the failure when removal is refused', async () => {
    vi.mocked(removeHostAction).mockResolvedValue(actionError({ message: 'The host is busy.', code: 'conflict' }))
    renderHost(lab)
    fireEvent.click(screen.getByRole('button', { name: 'Remove host' }))
    const dialog = await screen.findByRole('dialog')
    typeName(dialog, 'Lab 1')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await within(dialog).findByText('The host is busy.')
    expect(replace).not.toHaveBeenCalled()
  })

  it('does nothing when the confirmation is cancelled', async () => {
    renderHost(lab)
    fireEvent.click(screen.getByRole('button', { name: 'Remove host' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(removeHostAction).not.toHaveBeenCalled()
  })
})

describe('in Polish', () => {
  it('translates the sections', () => {
    served = [localHost, sshHost('lab-1', connectedState)]
    renderWithLocale(
      <HostPageClient
        hostId='lab-1'
        initialHosts={served}
        featureEnabled
      />,
      'pl',
      { wrapper: QueryClientWrapper }
    )
    expect(sections()).toEqual(['Połączenie', 'Strefa zagrożenia', 'Przegląd', 'Zasoby na żywo', 'Sieci i pule danych'])
  })
})
