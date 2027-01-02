import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff, sendBff } from '@/lib/http/bff'
import { createRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubViewport } from '@/shared/testing/viewport'
import { NewRemoteDesktopLoading, NewRemoteDesktopPage } from './new-remote-desktop-page'
import type { RemoteDesktop, RemoteDesktopHost } from '@/shared/contracts/remote-desktops'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/machines/new/ssh',
  useRouter: () => ({ push })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/server/orchestrator/remote-desktops/actions', () => ({ createRemoteDesktopAction: vi.fn() }))

const connections = '/api/bff/virtual-machines/machines/lab/build/connections'
let hosts: RemoteDesktopHost[] = []

const add = (available = true) =>
  render(
    <TooltipProvider>
      <NewRemoteDesktopPage
        protocol='ssh'
        available={{ value: available }}
        ownMachines={{ value: [] }}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )

beforeEach(() => {
  vi.clearAllMocks()
  stubViewport('desktop')
  hosts = [{ id: 'local', name: 'rebroid', state: 'ready' }]
  vi.mocked(getBff).mockImplementation(async url => {
    if (url === connections) return { connections: [], typedAddresses: true, foundAddresses: 'available' }
    return url.endsWith('/remote-desktops/hosts') ? { hosts } : { signIns: [] }
  })
  vi.mocked(sendBff).mockResolvedValue({ name: 'SSH' })
})

it('links the connection to the chosen machine instead of adding a remote desktop', async () => {
  render(
    <TooltipProvider>
      <NewRemoteDesktopPage
        protocol='ssh'
        available={{ value: true }}
        ownMachines={{ value: [{ hostId: 'lab', hostName: 'Lab', uuid: 'build', name: 'Build server' }] }}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Link to machine' }))
  fireEvent.click(await screen.findByRole('option', { name: 'Build server' }))
  await screen.findByText('Leave it empty to use the address the host finds.')
  fireEvent.click(screen.getByRole('button', { name: 'Add connection' }))
  await waitFor(() => expect(push).toHaveBeenCalledWith('/machines/vm/lab/build/console#connections'))
  expect(sendBff).toHaveBeenCalledWith(
    connections,
    expect.objectContaining({ protocol: 'ssh', host: null, port: 22, name: 'SSH' })
  )
  expect(createRemoteDesktopAction).not.toHaveBeenCalled()
})

it('connects from the agent where this server cannot, and says where the address is opened from', async () => {
  hosts = [{ id: 'lab', name: 'Lab', state: 'ready' }]
  vi.mocked(createRemoteDesktopAction).mockResolvedValue(actionOk({ id: 'new', name: 'NAS' } as RemoteDesktop))
  add(false)
  await screen.findByText('A host name or IP address that Lab can reach.')
  expect(screen.queryByText('Remote desktops cannot be opened from this server')).toBeNull()
  fireEvent.change(screen.getByRole('textbox', { name: /^Address/ }), { target: { value: 'nas.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add connection' }))
  await waitFor(() => expect(push).toHaveBeenCalledWith('/machines/remote/new'))
  expect(createRemoteDesktopAction).toHaveBeenCalledWith(expect.objectContaining({ host: 'nas.test', hostId: 'lab' }))
})

it('asks nothing about where it connects from without an agent, and says when there is no place at all', async () => {
  const { unmount } = add()
  await waitFor(() => expect(getBff).toHaveBeenCalledWith('/api/bff/remote-desktops/hosts', expect.anything()))
  expect(screen.queryByText('Connect from')).toBeNull()
  unmount()
  hosts = []
  add(false)
  expect(await screen.findByText('Remote desktops cannot be opened from this server')).toBeInTheDocument()
})

it('shows the empty inputs while the page loads, without letting anyone type into them', () => {
  render(
    <TooltipProvider>
      <NewRemoteDesktopLoading protocol='rdp' />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
  // A placeholder would hide its input from the accessibility tree.
  // eslint-disable-next-line testing-library/no-node-access -- `inert` has no query.
  expect(screen.getByRole('textbox', { name: /^Address/ }).closest('[inert]')).not.toBeNull()
  expect(screen.getByRole('textbox', { name: /^Port/ })).toHaveValue('3389')
})
