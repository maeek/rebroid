import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { ExternalDeviceConnection } from './device-connection'
import type { ExternalDevice } from '@/shared/contracts/external-device'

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

const renderSetup = (props: Partial<Parameters<typeof ExternalDeviceConnection>[0]> = {}) => {
  const onChange = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExternalDeviceConnection
        device={device}
        enabled
        canEnroll
        canConnect
        rememberDevices
        ownedByCurrentUser
        onChange={onChange}
        onForget={vi.fn()}
        {...props}
      />
    </QueryClientProvider>
  )
  return { onChange }
}

beforeEach(() => {
  send.mockReset()
})

it('remembers the device only when the person asks to skip verification next time', async () => {
  send.mockImplementation((_path, body) => Promise.resolve((body as { code?: string }).code ? ready(true) : device))
  const { onChange } = renderSetup()
  const remember = screen.getByRole('checkbox', { name: 'Skip verification next time' })
  expect(remember).not.toBeChecked()
  fireEvent.click(remember)
  expect(remember).toBeChecked()

  fireEvent.change(screen.getByRole('textbox', { name: 'Verification code' }), { target: { value: '123456' } })
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith(ready(true)))
  expect(send).toHaveBeenCalledWith(expect.any(String), {
    action: 'verify',
    attemptId,
    proof: 'phone_code',
    code: '123456',
    remember: true
  })
  // Requesting the notification never asks to remember the device.
  expect(send).toHaveBeenCalledWith(expect.any(String), { action: 'verify', attemptId, proof: 'phone_code' })
})

it('hides the option when an administrator turned remembered devices off', () => {
  send.mockResolvedValue(device)
  renderSetup({ rememberDevices: false })
  expect(screen.queryByRole('checkbox', { name: 'Skip verification next time' })).not.toBeInTheDocument()
})

it('shows when a connected device is remembered and lets the person stop remembering it', async () => {
  send.mockResolvedValue(ready(false))
  const { onChange } = renderSetup({ device: ready(true) })
  expect(screen.getByText(/Remembered: connecting skips verification until/)).toBeVisible()

  fireEvent.pointerDown(screen.getByRole('button', { name: 'Device actions' }))
  fireEvent.click(screen.getByRole('button', { name: 'Device actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Stop remembering' }))
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(ready(false)))
  expect(send).toHaveBeenCalledWith(expect.any(String), { action: 'forget-trust' })
})

it('lets the owner of a remembered device allow workflows to connect it', async () => {
  const allowed = { ...ready(true), unattendedConnect: true }
  send.mockResolvedValue(allowed)
  const { onChange } = renderSetup({ device: ready(true) })
  const workflows = screen.getByRole('checkbox', { name: 'Let workflows connect it' })
  expect(workflows).not.toBeChecked()
  fireEvent.click(workflows)
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(allowed))
  expect(send).toHaveBeenCalledWith(expect.any(String), { action: 'unattended-connect', enabled: true })
})

it.each([
  ['an unremembered device', { device: ready(false) }],
  ['someone other than the owner', { device: ready(true), ownedByCurrentUser: false }],
  ['an owner who cannot enroll devices', { device: ready(true), canEnroll: false }]
])('does not offer workflow connections for %s', (_case, props) => {
  renderSetup(props)
  expect(screen.queryByRole('checkbox', { name: 'Let workflows connect it' })).not.toBeInTheDocument()
})
