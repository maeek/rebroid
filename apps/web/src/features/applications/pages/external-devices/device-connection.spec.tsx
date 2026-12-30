import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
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

const verifyWithCode = () =>
  fireEvent.change(screen.getByRole('textbox', { name: 'Verification code' }), { target: { value: '123456' } })

it('offers to remember the device once the code is correct', async () => {
  const remembered = { ...ready(true), unattendedConnect: true }
  send.mockImplementation((_path, body) => {
    const action = (body as { action: string; code?: string }).action
    if (action === 'remember') return Promise.resolve(remembered)
    return Promise.resolve((body as { code?: string }).code ? ready(false) : device)
  })
  const { onChange } = renderSetup()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  verifyWithCode()

  const dialog = await screen.findByRole('dialog', { name: 'Remember Checkout VM?' })
  // Verification never remembers the device by itself.
  expect(send).toHaveBeenCalledWith(expect.any(String), {
    action: 'verify',
    attemptId,
    proof: 'phone_code',
    code: '123456'
  })
  const workflows = within(dialog).getByRole('switch', { name: 'Let workflows connect it' })
  expect(workflows).not.toBeChecked()
  fireEvent.click(workflows)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remember device' }))
  await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith(remembered))
  expect(send).toHaveBeenCalledWith(expect.any(String), {
    action: 'remember',
    attachmentId: ready(false).connection.attachmentId,
    unattendedConnect: true
  })
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByRole('switch', { name: 'Let workflows connect it' })).toBeChecked()
})

it('leaves the device unremembered when the person chooses not now, and offers it again from the menu', async () => {
  send.mockImplementation((_path, body) => Promise.resolve((body as { code?: string }).code ? ready(false) : device))
  renderSetup()
  verifyWithCode()
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Not now' }))
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(send).not.toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ action: 'remember' }))

  fireEvent.pointerDown(screen.getByRole('button', { name: 'Device actions' }))
  fireEvent.click(screen.getByRole('button', { name: 'Device actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remember device' }))
  const reopened = await screen.findByRole('dialog', { name: 'Remember Checkout VM?' })
  expect(reopened).toBeVisible()
  fireEvent.click(within(reopened).getByRole('button', { name: 'Not now' }))
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
})

it.each([
  ['an administrator turned remembered devices off', { rememberDevices: false }],
  ['the person cannot enroll devices', { canEnroll: false }]
])('does not offer to remember when %s', async (_case, props) => {
  send.mockImplementation((_path, body) => Promise.resolve((body as { code?: string }).code ? ready(false) : device))
  renderSetup({
    ...props,
    device: {
      ...device,
      connection: { ...device.connection, state: 'ready', attachmentId: ready(false).connection.attachmentId }
    }
  })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Device actions' }))
  fireEvent.click(screen.getByRole('button', { name: 'Device actions' }))
  await screen.findByRole('menuitem', { name: /Forget device/ })
  expect(screen.queryByRole('menuitem', { name: 'Remember device' })).not.toBeInTheDocument()
})

it('offers workflow access in the dialog only to the owner', async () => {
  send.mockImplementation((_path, body) => Promise.resolve((body as { code?: string }).code ? ready(false) : device))
  renderSetup({ ownedByCurrentUser: false })
  verifyWithCode()
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).queryByRole('switch')).not.toBeInTheDocument()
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
  const workflows = screen.getByRole('switch', { name: 'Let workflows connect it' })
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
  expect(screen.queryByRole('switch', { name: 'Let workflows connect it' })).not.toBeInTheDocument()
})

it('says in a toast why an action failed, and leaves the connection as it was', async () => {
  send.mockRejectedValue(new ActionResultError({ message: 'The policy changed.', code: 'forbidden', requestId: 'r-1' }))
  renderSetup({ device: ready(true) })
  fireEvent.click(screen.getByRole('switch', { name: 'Let workflows connect it' }))
  await vi.waitFor(() =>
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'Device action failed', requestId: 'r-1', variant: 'danger' })
    )
  )
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('keeps a failed connection on the page', async () => {
  send.mockRejectedValue(new ActionResultError({ message: 'No route.', code: 'internal', requestId: 'r-2' }))
  renderSetup({
    device: { ...device, connection: { ...device.connection, state: 'disconnected', attemptId: null } }
  })
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not connect to the device')
  expect(toast).not.toHaveBeenCalled()
})

it('warns when the device could not be remembered', async () => {
  send.mockImplementation((_path, body) =>
    Promise.resolve(
      (body as { action: string; code?: string }).code || (body as { action: string }).action === 'remember'
        ? ready(false)
        : device
    )
  )
  renderSetup()
  verifyWithCode()
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remember device' }))
  await vi.waitFor(() =>
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'Device not remembered', variant: 'warning' })
    )
  )
})
