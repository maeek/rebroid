// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewNetworkPage, previewNetworkReads, previewStoppedNetworkPage } from './inventory-preview'
import { DeleteNetworksDialog } from './network-delete-dialog'
import { NetworkPageClient } from './network-page-client'
import { NetworksPageClient } from './networks-page-client'

const push = vi.fn()
const replace = vi.fn()
const refresh = vi.fn()
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/admin/virtual-machines/networks',
  useRouter: () => ({ push, replace, refresh }),
  useSearchParams: () => new URLSearchParams()
}))

const actions = vi.hoisted(() => ({
  createVirtualMachineNetworkAction: vi.fn(),
  removeVirtualMachineNetworksAction: vi.fn(),
  readNetworksAttachedMachinesAction: vi.fn(),
  startVirtualMachineNetworksAction: vi.fn(),
  stopVirtualMachineNetworksAction: vi.fn(),
  restartVirtualMachineNetworksAction: vi.fn(),
  updateVirtualMachineNetworkConfigAction: vi.fn(),
  setVirtualMachineNetworkAutostartAction: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/network-actions', () => actions)

const wrap = { wrapper: QueryClientWrapper }
const done = { ok: true, data: undefined, requestId: 'r' }

const row = (name: string) => {
  const found = screen
    .getAllByRole('row')
    .find(candidate => candidate.hasAttribute('data-grid-row-index') && within(candidate).queryByText(name))
  if (!found) throw new Error(`Row ${name} not found`)
  return found
}

/** Answers the read of attached machines by network name; `null` is a network that could not be read. */
const attach = (machines: Record<string, string[] | null>) =>
  actions.readNetworksAttachedMachinesAction.mockImplementation(async (items: { networkName: string }[]) => ({
    ...done,
    data: items.map(({ networkName }) => {
      const names = machines[networkName] === undefined ? [] : machines[networkName]
      return names ? { ...done, data: names } : { ok: false, error: { message: 'x', code: 'internal' }, requestId: 'r' }
    })
  }))

beforeEach(() => {
  actions.removeVirtualMachineNetworksAction.mockImplementation(async (items: unknown[]) => ({
    ...done,
    data: items.map(() => done)
  }))
  attach({})
})
afterEach(() => {
  vi.clearAllMocks()
})

describe('Add network', () => {
  const open = () => {
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    fireEvent.click(screen.getByRole('button', { name: 'Add network' }))
    return screen.findByRole('dialog')
  }

  it('shows field problems and does not submit an invalid form', async () => {
    const dialog = await open()
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'default' } })
    fireEvent.change(within(dialog).getByLabelText(/^Network address/), { target: { value: '10.0.0.0' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add network' }))
    expect(await within(dialog).findByText('A network with this name already exists on the host.')).toBeTruthy()
    expect(within(dialog).getByText(/not the network or broadcast address/)).toBeTruthy()
    expect(actions.createVirtualMachineNetworkAction).not.toHaveBeenCalled()
  })

  it('creates the network on the chosen host and opens it', async () => {
    actions.createVirtualMachineNetworkAction.mockResolvedValue({
      ok: true,
      data: { host: {}, network: { hostId: 'local', uuid: 'n-9', name: 'lab' }, incomplete: [] },
      requestId: 'r'
    })
    const dialog = await open()
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'lab' } })
    fireEvent.change(within(dialog).getByLabelText(/^Network address/), { target: { value: '10.30.0.1' } })
    fireEvent.change(within(dialog).getByLabelText('First DHCP address'), { target: { value: '10.30.0.10' } })
    fireEvent.change(within(dialog).getByLabelText('Last DHCP address'), { target: { value: '10.30.0.99' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add network' }))
    await waitFor(() => expect(actions.createVirtualMachineNetworkAction).toHaveBeenCalledTimes(1))
    expect(actions.createVirtualMachineNetworkAction).toHaveBeenCalledWith({
      hostId: 'local',
      name: 'lab',
      forward: 'nat',
      ipv4: { address: '10.30.0.1', prefix: 24, dhcp: { start: '10.30.0.10', end: '10.30.0.99' } },
      autostart: true,
      start: true
    })
    await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/virtual-machines/networks/local/n-9'))
  })

  it('shows a refusal from the host in the dialog', async () => {
    actions.createVirtualMachineNetworkAction.mockResolvedValue({
      ok: false,
      error: { message: 'Could not create the network.', code: 'conflict', requestId: 'req-7' },
      requestId: 'req-7'
    })
    const dialog = await open()
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'lab' } })
    fireEvent.change(within(dialog).getByLabelText(/^Network address/), { target: { value: '10.30.0.1' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add network' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Could not create the network\..*req-7/)
    expect(push).not.toHaveBeenCalled()
  })
})

describe('Delete network from the grid', () => {
  it('deletes only the stopped networks of a selection, after naming the attached machines', async () => {
    attach({ 'isolated-lab': ['build-ubuntu'] })
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    fireEvent.click(within(row('isolated-lab')).getByRole('checkbox'))
    fireEvent.click(within(row('host-bridge')).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('1 machine is attached')).toBeTruthy()
    expect(within(dialog).getByText('build-ubuntu')).toBeTruthy()
    expect(actions.removeVirtualMachineNetworksAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete network' }))
    await waitFor(() => expect(actions.removeVirtualMachineNetworksAction).toHaveBeenCalledTimes(1))
    expect(actions.removeVirtualMachineNetworksAction).toHaveBeenCalledWith([{ hostId: 'local', uuid: 'n-2' }])
  })

  it('reads the attached machines of several networks in one request and says when one could not be read', async () => {
    attach({ lab: ['build-ubuntu'], guests: null })
    const { network } = previewStoppedNetworkPage
    if (!network) throw new Error('Expected a network')
    const networks = ['lab', 'guests', 'empty'].map(name => ({ ...network, uuid: name, name }))
    render(
      <DeleteNetworksDialog
        networks={networks}
        pending={false}
        onConfirm={vi.fn()}
        onOpenChange={vi.fn()}
      />,
      wrap
    )
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('build-ubuntu')).toBeTruthy()
    expect(within(dialog).getByText('The machines attached to the network could not be checked.')).toBeTruthy()
    expect(actions.readNetworksAttachedMachinesAction.mock.calls).toEqual([
      [networks.map(({ hostId, name }) => ({ hostId, networkName: name }))]
    ])
  })

  it('leaves the delete button off while a selection has no stopped network', () => {
    render(<NetworksPageClient source={{ value: { ok: true, data: previewNetworkReads } }} />, wrap)
    fireEvent.click(within(row('host-bridge')).getByRole('checkbox'))
    expect(screen.getByRole('button', { name: 'Delete selected' }).hasAttribute('disabled')).toBe(true)
  })
})

describe('Delete network from its page', () => {
  it('asks for the network name, deletes it and returns to the list', async () => {
    render(<NetworkPageClient data={previewStoppedNetworkPage} />, wrap)
    fireEvent.click(screen.getByRole('button', { name: 'Delete network' }))
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Delete network' })
    expect(confirm.hasAttribute('disabled')).toBe(true)
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: previewStoppedNetworkPage.network?.name }
    })
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false))
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(actions.removeVirtualMachineNetworksAction).toHaveBeenCalledWith([
        { hostId: 'local', uuid: previewStoppedNetworkPage.network?.uuid }
      ])
    )
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/virtual-machines/networks'))
  })

  it('warns about attached machines and keeps the button off while the network is active', async () => {
    render(<NetworkPageClient data={previewNetworkPage} />, wrap)
    expect(screen.getByText('Stop the network before deleting it.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delete network' }).hasAttribute('disabled')).toBe(true)
  })

  it('names the attached machines in the dialog', async () => {
    render(<NetworkPageClient data={previewStoppedNetworkPage} />, wrap)
    fireEvent.click(screen.getByRole('button', { name: 'Delete network' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/machines are attached/)).toBeTruthy()
  })
})
