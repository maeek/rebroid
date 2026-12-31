import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { ExternalDeviceConnection } from './device-connection'
import type { ExternalDevice } from '@/shared/contracts/external-device'

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))

const send = vi.mocked(sendBff)
const attemptId = '00000000-0000-4000-8000-000000000001'
const device: ExternalDevice = {
  kind: 'external',
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Checkout VM',
  ownerUserId: 'owner',
  transport: 'tcp',
  createdAt: '2026-01-01T12:00:00Z',
  remembered: false,
  rememberedUntil: null,
  unattendedConnect: false,
  connection: { state: 'awaiting_verification', attemptId, attachmentId: null, failure: null, observedAt: null }
}
const ready = (remembered: boolean): ExternalDevice => ({
  ...device,
  remembered,
  rememberedUntil: remembered ? '2027-01-10T12:00:00Z' : null,
  connection: { ...device.connection, state: 'ready', attachmentId: '00000000-0000-4000-8000-000000000003' }
})

function Harness(
  props: Partial<Parameters<typeof ExternalDeviceConnection>[0]> & { onChange: (device: ExternalDevice) => void }
) {
  const [current, setCurrent] = useState(props.device ?? device)
  return (
    <ExternalDeviceConnection
      // The device page refreshes after verification and remounts this per attachment.
      key={current.connection.attachmentId ?? current.connection.attemptId ?? current.id}
      enabled
      canEnroll
      canConnect
      rememberDevices
      ownedByCurrentUser
      onForget={vi.fn()}
      {...props}
      device={current}
      onChange={changed => {
        setCurrent(changed)
        props.onChange(changed)
      }}
    />
  )
}

const renderSetup = (props: Partial<Parameters<typeof ExternalDeviceConnection>[0]> = {}) => {
  const onChange = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness
        {...props}
        onChange={onChange}
      />
    </QueryClientProvider>
  )
  return { onChange }
}

beforeEach(() => {
  send.mockReset()
})

it.each([
  ['an unremembered device', { device: ready(false) }],
  ['someone other than the owner', { device: ready(true), ownedByCurrentUser: false }],
  ['an owner who cannot enroll devices', { device: ready(true), canEnroll: false }]
])('does not offer workflow connections for %s', (_case, props) => {
  renderSetup(props)
  expect(screen.queryByRole('switch', { name: 'Let workflows connect it' })).not.toBeInTheDocument()
})

it('says that delivery is not confirmed when the answer to sending was lost', async () => {
  send.mockRejectedValue(new TypeError('fetch failed'))
  renderSetup()
  expect(await screen.findByText(/Delivery could not be confirmed/)).toBeVisible()
  expect(toast).not.toHaveBeenCalled()
})
