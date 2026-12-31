// @vitest-environment jsdom

import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewStoppedNetworkPage } from './inventory-preview'
import { DeleteNetworksDialog } from './network-delete-dialog'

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

describe('Delete network from the grid', () => {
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
})
