import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { RemoteDesktopSettingsPageClient } from './page-client'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/networking/remote-desktops'
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))

const url = '/api/bff/platform/remote-desktop-settings'
const save = () => screen.getByRole('button', { name: 'Save changes' })

beforeEach(() => {
  vi.mocked(sendBff)
    .mockReset()
    .mockImplementation(async (_url, body) => body as never)
})

it('allows the port of the server that is named, and no invalid one', async () => {
  render(<RemoteDesktopSettingsPageClient initialSettings={{ serverSshPort: null }} />)
  expect(screen.queryByLabelText('SSH port')).toBeNull()
  fireEvent.click(screen.getByRole('switch'))
  const port = screen.getByLabelText('SSH port')
  expect(port).toHaveValue('22')

  fireEvent.change(port, { target: { value: '' } })
  expect(screen.getByText('Enter a port from 1 to 65535.')).toBeVisible()
  expect(save()).toBeDisabled()

  fireEvent.change(port, { target: { value: '2222' } })
  fireEvent.click(save())
  await waitFor(() => expect(sendBff).toHaveBeenCalledWith(url, { serverSshPort: 2222 }, 'PATCH'))
})

it('refuses the server again when it is turned off', async () => {
  render(<RemoteDesktopSettingsPageClient initialSettings={{ serverSshPort: 2222 }} />)
  fireEvent.click(screen.getByRole('switch'))
  fireEvent.click(save())
  await waitFor(() => expect(sendBff).toHaveBeenCalledWith(url, { serverSshPort: null }, 'PATCH'))
})
