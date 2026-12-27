import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { RdpSection } from './rdp-section'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'
import type { MachineRdpInfo } from '@rebroid/core/virtual-machines/console'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const rdpUrl = `/api/bff/virtual-machines/machines/${hostId}/${uuid}/console/rdp`
const signIn = (id: string, secret: SavedSignIn['secret']): SavedSignIn => ({
  id,
  name: id,
  username: 'maek',
  domain: '',
  secret,
  createdAt: '2026-12-17T10:01:00.000Z',
  updatedAt: '2026-12-17T10:01:00.000Z'
})

let info: MachineRdpInfo
const show = (props: Partial<Parameters<typeof RdpSection>[0]> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RdpSection
        hostId={hostId}
        uuid={uuid}
        current
        canSetAddress={false}
        savesSignIn
        {...props}
      />
    </QueryClientProvider>
  )

const pick = (name: string) => {
  const option = screen.getByRole('option', { name })
  fireEvent.pointerDown(option)
  fireEvent.click(option)
}

beforeEach(() => {
  vi.resetAllMocks()
  info = {
    state: 'available',
    addresses: ['192.0.2.10'],
    storedAddress: null,
    certificate: { state: 'none', pinned: null, offered: null },
    signInId: null
  }
  vi.mocked(getBff).mockImplementation(async url =>
    url === rdpUrl ? info : { signIns: [signIn('laptop', 'password'), signIn('server', 'key')] }
  )
  vi.mocked(sendBff).mockImplementation(async (_url, body) => ({
    signInId: (body as { signInId: string | null }).signInId
  }))
})

describe('RDP in the Console tab', () => {
  it('chooses a saved sign-in, and goes back to asking', async () => {
    show()
    const choice = await screen.findByRole('combobox', { name: 'Sign-in' })
    expect(choice).toHaveTextContent('Ask each time')
    fireEvent.click(choice)
    // A private key does not sign in to RDP.
    await screen.findByRole('option', { name: 'laptop (maek)' })
    expect(screen.queryByRole('option', { name: /server/ })).not.toBeInTheDocument()
    pick('laptop (maek)')
    expect(sendBff).toHaveBeenCalledWith(`${rdpUrl}/sign-in`, { address: null, signInId: 'laptop' }, 'PATCH')
    await waitFor(() => expect(choice).toHaveTextContent('laptop (maek)'))

    fireEvent.click(choice)
    await screen.findByRole('option', { name: 'Ask each time' })
    pick('Ask each time')
    expect(sendBff).toHaveBeenLastCalledWith(`${rdpUrl}/sign-in`, { address: null, signInId: null }, 'PATCH')
    await waitFor(() => expect(choice).toHaveTextContent('Ask each time'))
  })

  it('shows the address to those who may change it, and the sign-in where it can be saved', async () => {
    const view = show({ canSetAddress: true, savesSignIn: false })
    expect(await screen.findByText('192.0.2.10, found by the host.')).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    view.unmount()
    show()
    expect(await screen.findByRole('combobox')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument()
  })

  it('is absent where the guest cannot be reached', async () => {
    info = { ...info, state: 'unsupported' }
    const { container } = show()
    await waitFor(() => expect(getBff).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
