import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import {
  acceptHostKeyAction,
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

beforeEach(() => {
  servedKey = hostKey
  servedConsoles = {}
  vi.mocked(getBff).mockImplementation((url: string) => {
    if (url.includes('/public-key')) return Promise.resolve(servedKey)
    if (url.endsWith('/hosts')) return Promise.resolve(served)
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
  it('shows status, connection, access key, console, links and remove', async () => {
    renderHost(sshHost('lab-1', connectedState, {}, 'Lab 1'), true, { 'lab-1': { session: 'open', failure: null } })
    expect(sections()).toEqual([
      'Status',
      'Connection',
      'Access key',
      'Console',
      'Networks and storage pools',
      'Remove host'
    ])
    const status = screen.getByRole('region', { name: 'Status' })
    expect(status).toHaveTextContent('Connected')
    expect(status).toHaveTextContent('9.0.0')
    expect(status).toHaveTextContent('7.2.0')
    expect(screen.getByRole('region', { name: 'Console' })).toHaveTextContent('Open')
    expect(await screen.findByLabelText('Public key')).toHaveValue(hostKey.publicKey)
    const [networks, pools] = screen.getAllByRole('link', { name: 'Open' })
    expect(networks).toHaveAttribute('href', '/virtual-machines/networks?host=lab-1')
    expect(pools).toHaveAttribute('href', '/virtual-machines/storage-pools?host=lab-1')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('drops the links to networks and pools while the feature is off', () => {
    renderHost(sshHost('lab-1', connectedState), false)
    expect(sections()).not.toContain('Networks and storage pools')
  })

  it('saves only an edited connection and shows the saved host', async () => {
    const lab = sshHost('lab-1', connectedState, {}, 'Lab 1')
    vi.mocked(updateHostAction).mockResolvedValue(actionOk({ ...lab, name: 'Lab one' }))
    renderHost(lab)
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Lab one' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Enabled' }))
    fireEvent.click(save)
    await waitFor(() => expect(updateHostAction).toHaveBeenCalled())
    expect(updateHostAction).toHaveBeenCalledWith(
      'lab-1',
      expect.objectContaining({ name: 'Lab one', enabled: false, port: 22, poolSize: 3 })
    )
  })

  it('re-keys behind a confirmation that says the old key stays in use', async () => {
    vi.mocked(rekeyHostAction).mockImplementation(() => {
      servedKey = { ...hostKey, pending: true }
      return Promise.resolve(actionOk(servedKey))
    })
    renderHost(sshHost('lab-1', connectedState, {}, 'Lab 1'))
    fireEvent.click(screen.getByRole('button', { name: 'Re-key' }))
    const dialog = await screen.findByRole('dialog', { name: 'Re-key Lab 1?' })
    expect(dialog).toHaveTextContent('The old key stays in use until a connection with the new key succeeds.')
    expect(rekeyHostAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Re-key' }))
    await waitFor(() => expect(rekeyHostAction).toHaveBeenCalledWith('lab-1'))
    expect(await screen.findByText(/A new key is waiting for its first connection/)).toBeInTheDocument()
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
    const status = screen.getByRole('region', { name: 'Status' })
    expect(status).toHaveTextContent('Unreachable')
    expect(status).toHaveTextContent('Connecting to the host timed out.')
    expect(screen.getByRole('region', { name: 'Console' })).toHaveTextContent('The host refused the console channel.')
  })

  it('shows a disabled host as idle', () => {
    renderHost(sshHost('lab-2', { state: 'disabled' }, { enabled: false }), true, {
      'lab-2': { session: 'idle', failure: null }
    })
    expect(screen.getByRole('region', { name: 'Status' })).toHaveTextContent('Disabled')
    expect(screen.getByRole('region', { name: 'Console' })).toHaveTextContent('Idle')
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
      const notice = screen.getByRole('status', { name: '' })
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

describe('the local host', () => {
  it('is read-only: status and console only, with the deployment caption', () => {
    renderHost(localHost, false)
    expect(sections()).toEqual(['Status', 'Console'])
    expect(screen.getByText(/Deployment configuration defines the local host/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove host' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Re-key' })).toBeNull()
  })

  it('keeps the links to networks and pools while the feature is on', () => {
    renderHost(localHost)
    expect(sections()).toEqual(['Status', 'Console', 'Networks and storage pools'])
  })
})

describe('removing a host', () => {
  const lab = sshHost('lab-1', connectedState, {}, 'Lab 1')

  it('asks first, says machine records stay, then removes and returns to the list', async () => {
    vi.mocked(removeHostAction).mockResolvedValue(actionOk(undefined))
    renderHost(lab)
    fireEvent.click(screen.getByRole('button', { name: 'Remove host' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove Lab 1?' })
    expect(dialog).toHaveTextContent('Machine records stay for the grace period.')
    expect(removeHostAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(removeHostAction).toHaveBeenCalledWith('lab-1'))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/virtual-machines/hosts'))
  })

  it('stays on the page with the failure when removal is refused', async () => {
    vi.mocked(removeHostAction).mockResolvedValue(actionError({ message: 'The host is busy.', code: 'conflict' }))
    renderHost(lab)
    fireEvent.click(screen.getByRole('button', { name: 'Remove host' }))
    const dialog = await screen.findByRole('dialog')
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
    expect(sections()).toEqual(['Stan', 'Połączenie', 'Klucz dostępu', 'Konsola', 'Sieci i pule danych', 'Usuń hosta'])
  })
})
