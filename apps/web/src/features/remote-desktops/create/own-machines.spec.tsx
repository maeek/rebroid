import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { NewRemoteDesktopPage } from './new-remote-desktop-page'

vi.mock('next/navigation', () => ({
  usePathname: () => '/machines/new/remote',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: async () => ({ signIns: [] }), sendBff: vi.fn() }))
vi.mock('@/server/orchestrator/remote-desktops/actions', () => ({ createRemoteDesktopAction: vi.fn() }))

const machine = { hostId: 'lab-1', hostName: 'Lab', uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01', name: 'Build server' }

describe('a remote desktop for a virtual machine of the account', () => {
  it('leads to the connections on the page of the machine', () => {
    render(
      <NewRemoteDesktopPage
        available={{ value: true }}
        ownMachines={{ value: [machine] }}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('link', { name: 'Open the connections of Build server' })).toHaveAttribute(
      'href',
      `/machines/vm/lab-1/${machine.uuid}/console#connections`
    )
    expect(screen.getByRole('button', { name: 'Add remote desktop' })).toBeInTheDocument()
  })

  it('names the host only where the machines are on several', () => {
    const { rerender } = render(
      <NewRemoteDesktopPage
        available={{ value: true }}
        ownMachines={{ value: [machine, { ...machine, uuid: 'other', name: 'Test server' }] }}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.queryByText('Lab')).not.toBeInTheDocument()
    rerender(
      <NewRemoteDesktopPage
        available={{ value: true }}
        ownMachines={{ value: [machine, { ...machine, hostId: 'rack', hostName: 'Rack' }] }}
      />
    )
    expect(screen.getByText('Lab')).toBeInTheDocument()
    expect(screen.getByText('Rack')).toBeInTheDocument()
  })

  it('is not mentioned without such a machine', () => {
    render(
      <NewRemoteDesktopPage
        available={{ value: true }}
        ownMachines={{ value: [] }}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.queryByRole('heading', { name: 'Is it one of your virtual machines?' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add remote desktop' })).toBeInTheDocument()
  })
})
