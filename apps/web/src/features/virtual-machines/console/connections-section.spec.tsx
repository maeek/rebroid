import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { ConnectionsSection } from './connections-section'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'
import type { MachineConnection, MachineConnections } from '@rebroid/core/virtual-machines/connections'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const url = '/api/bff/virtual-machines/machines/lab-1/x/connections'
const connection = (overrides: Partial<MachineConnection> = {}): MachineConnection => ({
  id: 'one',
  name: 'Shell',
  protocol: 'ssh',
  host: null,
  port: 22,
  ...plainConnectionAccess,
  identity: { pinned: null, offered: null },
  createdAt: '2026-12-25T10:00:00.000Z',
  ...overrides
})

let answer: MachineConnections
let savedSignIns: SavedSignIn[] = []
const everything = { use: true, manage: true, typeAddress: true }

const renderSection = (props: Partial<Parameters<typeof ConnectionsSection>[0]> = {}) =>
  render(
    <ConnectionsSection
      hostId='lab-1'
      uuid='x'
      hostKind='agent'
      abilities={everything}
      {...props}
    />,
    { wrapper: QueryClientWrapper }
  )

const rowFor = async (name: string) => {
  await screen.findByText(name)
  const row = screen.getAllByRole('row').find(item => within(item).queryByText(name))
  if (!row) throw new Error(`No row for ${name}`)
  return row
}
const openAdd = async () => {
  const add = await screen.findByRole('button', { name: 'Add' })
  await waitFor(() => expect(add).toBeEnabled())
  fireEvent.click(add)
  return screen.findByRole('dialog', { name: 'Add a connection' })
}
const type = (dialog: HTMLElement, label: string | RegExp, value: string) =>
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } })

beforeEach(() => {
  vi.resetAllMocks()
  savedSignIns = []
  answer = { connections: [connection()], typedAddresses: true, foundAddresses: 'available' }
  vi.mocked(getBff).mockImplementation(async path =>
    path.endsWith('saved-sign-ins') ? { signIns: savedSignIns } : answer
  )
  vi.mocked(sendBff).mockResolvedValue(connection())
})

describe('the list of connections', () => {
  it('names the protocol, and says when the host finds the address', async () => {
    answer.connections.push(connection({ id: 'two', name: 'Desktop', protocol: 'vnc', host: '192.0.2.20', port: 5901 }))
    renderSection()
    const shell = await rowFor('Shell')
    expect(within(shell).getByText('SSH')).toBeInTheDocument()
    expect(within(shell).getByText('Found by the host')).toBeInTheDocument()
    const desktop = await rowFor('Desktop')
    expect(within(desktop).getByText('192.0.2.20')).toBeInTheDocument()
    expect(within(desktop).getByText('5901')).toBeInTheDocument()
  })

  it('has no actions for someone who may only use them, and is absent when it is empty', async () => {
    const abilities = { use: true, manage: false, typeAddress: false }
    const view = renderSection({ abilities })
    await rowFor('Shell')
    expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Shell' })).not.toBeInTheDocument()
    view.unmount()
    answer = { ...answer, connections: [] }
    renderSection({ abilities })
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Connections' })).not.toBeInTheDocument())
  })

  it('says when it could not be read', async () => {
    vi.mocked(getBff).mockRejectedValue(new Error('unreachable'))
    renderSection()
    expect(await screen.findByText('The connections could not be read')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  })

  it('deletes after a question', async () => {
    renderSection()
    fireEvent.contextMenu(await rowFor('Shell'))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete Shell?' })
    expect(sendBff).not.toHaveBeenCalled()
    answer = { ...answer, connections: [] }
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(sendBff).toHaveBeenCalledWith(`${url}/one`, {}, 'DELETE'))
    expect(await screen.findByText('No connections')).toBeInTheDocument()
  })
})

describe('adding a connection', () => {
  it('fills in the port and the name of the protocol, and leaves the address to the host', async () => {
    renderSection()
    const dialog = await openAdd()
    fireEvent.click(within(dialog).getByRole('radio', { name: 'VNC' }))
    expect(within(dialog).getByLabelText('Port')).toHaveValue(5900)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledWith(url, {
        name: 'VNC',
        protocol: 'vnc',
        port: 5900,
        host: null,
        ...plainConnectionAccess
      })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('takes a typed address, and none that is a URL', async () => {
    renderSection()
    const dialog = await openAdd()
    type(dialog, 'Address (optional)', 'https://example.com')
    expect(within(dialog).getByText('Enter a host name or an IP address, without a port.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeDisabled()
    type(dialog, 'Address (optional)', '192.0.2.20')
    type(dialog, 'Name', 'Shell')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledWith(url, {
        name: 'Shell',
        protocol: 'ssh',
        port: 22,
        host: '192.0.2.20',
        ...plainConnectionAccess
      })
    )
  })

  it('uses a saved sign-in that the protocol can use', async () => {
    const signIn = { domain: '', createdAt: '2026-12-25T10:00:00.000Z', updatedAt: '2026-12-25T10:00:00.000Z' }
    savedSignIns = [
      { ...signIn, id: 'with-key', name: 'Deploy key', username: 'deploy', secret: 'key' },
      { ...signIn, id: 'with-password', name: 'Lab screens', username: '', secret: 'password' }
    ]
    renderSection()
    const dialog = await openAdd()
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Sign-in' }))
    const option = await screen.findByRole('option', { name: 'Deploy key (deploy)' })
    expect(screen.queryByRole('option', { name: 'Lab screens' })).not.toBeInTheDocument()
    fireEvent.pointerDown(option, { pointerType: 'mouse' })
    fireEvent.click(option)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledWith(url, expect.objectContaining({ protocol: 'ssh', signInId: 'with-key' }))
    )
  })

  it("says that the switch already offers the machine's own RDP", async () => {
    renderSection()
    const dialog = await openAdd()
    fireEvent.click(within(dialog).getByRole('radio', { name: 'RDP' }))
    expect(within(dialog).getByText(/already offers RDP on port 3389/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeDisabled()
    type(dialog, 'Port', '3390')
    expect(within(dialog).queryByText(/already offers RDP/)).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeEnabled()
  })

  it.each([
    ['ssh', 'unsupported', 'On a host over SSH an address is always needed.'],
    ['agent', 'agent-update-needed', /The agent of this host is from an older version/],
    ['local', 'unsupported', 'Rebroid cannot connect to an address that this host finds.']
  ] as const)(
    'needs an address on a host of the kind %s where found ones are %s',
    async (hostKind, foundAddresses, reason) => {
      answer = { ...answer, foundAddresses }
      renderSection({ hostKind })
      const dialog = await openAdd()
      expect(within(dialog).getByText(reason)).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: 'Add' })).toBeDisabled()
      type(dialog, 'Address', '192.0.2.20')
      expect(within(dialog).getByRole('button', { name: 'Add' })).toBeEnabled()
    }
  )

  it('says why no address can be entered', async () => {
    const view = renderSection({ abilities: { ...everything, typeAddress: false } })
    let dialog = await openAdd()
    expect(within(dialog).getByText(/needs the permission Remote desktops: Add and change/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Address (optional)')).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeEnabled()
    view.unmount()

    answer = { ...answer, typedAddresses: false }
    renderSection()
    dialog = await openAdd()
    expect(within(dialog).getByText(/the stream-relay service is not available/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Address (optional)')).toBeDisabled()
  })

  it('keeps the dialog open with the reason when it fails', async () => {
    vi.mocked(sendBff).mockRejectedValue(
      new ActionResultError({
        message: 'Refused',
        messageKey: 'errors.orchestrator.machine_connection_limit_reached',
        code: 'conflict',
        status: 409,
        requestId: 'req-1'
      })
    )
    renderSection()
    const dialog = await openAdd()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    expect(await within(dialog).findByText('The connection was not added')).toBeInTheDocument()
    expect(within(dialog).getByText(/The machine has the most remote connections it can\./)).toBeInTheDocument()
  })
})

describe('editing a connection', () => {
  const edit = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name: `Edit ${name}` }))
    return screen.findByRole('dialog', { name: 'Edit connection' })
  }

  it('starts from what is stored', async () => {
    renderSection()
    const dialog = await edit('Shell')
    type(dialog, 'Port', '2222')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledWith(
        `${url}/one`,
        { name: 'Shell', protocol: 'ssh', port: 2222, host: null, ...plainConnectionAccess },
        'PATCH'
      )
    )
  })

  it('only renames one whose address the account may not type', async () => {
    answer = { ...answer, connections: [connection({ host: '192.0.2.20' })] }
    renderSection({ abilities: { ...everything, typeAddress: false } })
    const dialog = await edit('Shell')
    expect(within(dialog).getByLabelText('Port')).toBeDisabled()
    expect(within(dialog).getByLabelText('Address (optional)')).toBeDisabled()
    type(dialog, 'Name', 'Renamed')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('renames one that nothing could reach now', async () => {
    answer = { ...answer, typedAddresses: false, foundAddresses: 'unsupported' }
    renderSection()
    const dialog = await edit('Shell')
    type(dialog, 'Name', 'Renamed')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled()
    type(dialog, 'Port', '2222')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})
