import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { ServerSshSetting } from './server-ssh-setting'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const url = '/api/bff/platform/remote-desktop-settings'
const save = () => screen.getByRole('button', { name: 'Save' })

const open = async (serverSshPort: number | null) => {
  vi.mocked(getBff).mockResolvedValue({ serverSshPort })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ServerSshSetting />
    </QueryClientProvider>
  )
  fireEvent.click(screen.getByRole('button', { name: 'SSH to this server' }))
  return screen.findByRole('switch', { name: 'Allow SSH' })
}

beforeEach(() => {
  vi.mocked(sendBff)
    .mockReset()
    .mockImplementation(async (_url, body) => body as never)
})

it('allows the port of the server that is named, and no invalid one', async () => {
  fireEvent.click(await open(null))
  const port = screen.getByLabelText('Port')
  expect(port).toHaveValue('22')

  fireEvent.change(port, { target: { value: '' } })
  expect(screen.getByText('Enter a port from 1 to 65535.')).toBeVisible()
  expect(save()).toBeDisabled()

  fireEvent.change(port, { target: { value: '2222' } })
  fireEvent.click(save())
  await waitFor(() => expect(sendBff).toHaveBeenCalledWith(url, { serverSshPort: 2222 }, 'PATCH'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

it('refuses the server again when it is turned off', async () => {
  fireEvent.click(await open(2222))
  fireEvent.click(save())
  await waitFor(() => expect(sendBff).toHaveBeenCalledWith(url, { serverSshPort: null }, 'PATCH'))
})
