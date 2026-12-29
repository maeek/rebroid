import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { connectPlatformNetworkContainerAction } from '@/server/orchestrator/platform/network-actions'
import { ActionResultError, actionError, actionOk } from '@/shared/actions/action-result'
import { ConnectNetworkButton } from './connect-network-button'
import type { ConnectTarget } from './use-connect-candidates'
import type { NetworkCandidateContainer, PlatformNetwork } from '@/shared/contracts/platform'

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh })
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/platform/network-actions', () => ({ connectPlatformNetworkContainerAction: vi.fn() }))

const network = (name: string, facts: Partial<PlatformNetwork> = {}): PlatformNetwork => ({
  id: `${name}-id`,
  shortId: name,
  name,
  driver: 'bridge',
  scope: 'local',
  createdAt: null,
  internal: false,
  attachable: false,
  ingress: false,
  labels: {},
  managed: false,
  containers: [],
  subnets: ['172.20.0.0/24'],
  gateways: ['172.20.0.1'],
  ...facts
})
const web: NetworkCandidateContainer = {
  id: 'web-id',
  shortId: 'web',
  names: ['web'],
  image: 'nginx:latest',
  state: 'running',
  networks: ['front'],
  managed: false,
  applicationId: null,
  ownService: false
}
const connect = vi.mocked(connectPlatformNetworkContainerAction)

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getBff).mockResolvedValue([network('shop'), network('bridge'), network('front')])
})

const open = (target: ConnectTarget, name: string) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConnectNetworkButton target={target} />
    </QueryClientProvider>
  )
  expect(getBff).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name }))
  expect(screen.getByRole('dialog', { name })).toBeVisible()
}
const openForContainer = () => open({ hostId: 'local', container: web }, 'Connect to a network')

const choose = async (field: string, option: RegExp) => {
  const input = screen.getByRole('combobox', { name: new RegExp(field) })
  await waitFor(() => expect(input).toBeEnabled())
  fireEvent.click(input)
  fireEvent.click(await screen.findByRole('option', { name: option }))
}
const openOptions = () => fireEvent.click(screen.getByText('Fixed address and other names'))
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Connect' }))

it('connects the container to a network with an address and another name', async () => {
  connect.mockResolvedValue(actionOk({ networkId: 'shop-id', containerId: 'web-id', connected: true }))
  openForContainer()
  expect(screen.getByRole('combobox')).toHaveAttribute('placeholder', 'Loading networks…')
  expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled()
  expect(getBff).toHaveBeenCalledExactlyOnceWith('/api/bff/platform/hosts/local/networks', expect.any(AbortSignal))

  await choose('Network', /^shop/)
  expect(screen.queryByRole('option', { name: /^front/ })).toBeNull()
  openOptions()
  expect(screen.queryByRole('textbox', { name: 'IPv6 address' })).toBeNull()
  expect(screen.getByRole('textbox', { name: 'IPv4 address' })).toHaveAccessibleDescription(
    'Inside 172.20.0.0/24. Leave it empty and Docker chooses one.'
  )
  type('IPv4 address', '172.20.0.9')
  type('Other names', 'store')
  fireEvent.blur(screen.getByRole('textbox', { name: 'Other names' }))
  submit()

  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  expect(connect).toHaveBeenCalledExactlyOnceWith(
    { hostId: 'local', id: 'shop-id' },
    { containerId: 'web-id', ipv4Address: '172.20.0.9', aliases: ['store'] }
  )
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

it('says what is wrong with an address before anything is sent', async () => {
  openForContainer()
  await choose('Network', /^shop/)
  openOptions()
  type('IPv4 address', '172.20.0.1')
  expect(screen.queryByText('This is the address of the gateway.')).toBeNull()
  submit()
  expect(await screen.findByText('This is the address of the gateway.')).toBeVisible()
  expect(connect).not.toHaveBeenCalled()
})

it('keeps what was typed when the host refuses', async () => {
  connect.mockResolvedValue(actionError({ message: 'This address is already in use on shop. Choose another one.' }))
  openForContainer()
  await choose('Network', /^shop/)
  openOptions()
  type('IPv4 address', '172.20.0.9')
  submit()
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Could not connect the container')
  expect(alert).toHaveTextContent('This address is already in use on shop.')
  expect(screen.getByRole('textbox', { name: 'IPv4 address' })).toHaveValue('172.20.0.9')
  expect(refresh).not.toHaveBeenCalled()
})

it('offers neither an address nor names on the default bridge', async () => {
  openForContainer()
  await choose('Network', /^bridge/)
  expect(screen.getByText(/^Docker chooses the address on this network/)).toBeVisible()
  expect(screen.queryByText('Fixed address and other names')).toBeNull()
})

it('connects a container from the page of the network', async () => {
  vi.mocked(getBff).mockResolvedValue([web, { ...web, id: 'db-id', names: ['db'], networks: ['shop'] }])
  connect.mockResolvedValue(actionOk({ networkId: 'shop-id', containerId: 'web-id', connected: true }))
  open({ hostId: 'local', network: network('shop') }, 'Connect a container')
  await choose('Container', /^web/)
  expect(screen.queryByRole('option', { name: /^db/ })).toBeNull()
  submit()
  await waitFor(() =>
    expect(connect).toHaveBeenCalledWith({ hostId: 'local', id: 'shop-id' }, { containerId: 'web-id' })
  )
  expect(getBff).toHaveBeenCalledWith('/api/bff/platform/hosts/local/network-candidates', expect.any(AbortSignal))
})

it('says when nothing is left to choose, and reads again after a failure', async () => {
  vi.mocked(getBff)
    .mockRejectedValueOnce(new ActionResultError({ message: 'The host is away.', code: 'conflict', requestId: 'r' }))
    .mockResolvedValue([network('front')])
  openForContainer()
  expect(await screen.findByText('Could not load the networks')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /retry|again/i }))
  expect(await screen.findByText('There is no other network that this container can join.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled()
})
