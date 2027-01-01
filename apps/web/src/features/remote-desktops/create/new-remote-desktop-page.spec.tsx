import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff, sendBff } from '@/lib/http/bff'
import { createRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubViewport } from '@/shared/testing/viewport'
import { NewRemoteDesktopLoading, NewRemoteDesktopPage } from './new-remote-desktop-page'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/machines/new/ssh',
  useRouter: () => ({ push })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/server/orchestrator/remote-desktops/actions', () => ({ createRemoteDesktopAction: vi.fn() }))

const connections = '/api/bff/virtual-machines/machines/lab/build/connections'

beforeEach(() => {
  vi.clearAllMocks()
  stubViewport('desktop')
  vi.mocked(getBff).mockImplementation(async url =>
    url === connections ? { connections: [], typedAddresses: true, foundAddresses: 'available' } : { signIns: [] }
  )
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
