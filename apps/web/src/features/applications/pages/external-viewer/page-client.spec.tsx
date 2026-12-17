import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { ExternalViewerPane } from './page-client'
import type { ExternalDevice } from '@/shared/contracts/external-device'

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn() }))

const send = vi.mocked(sendBff)
const device: ExternalDevice = {
  kind: 'external',
  id: '00000000-0000-4000-8000-000000000002',
  name: 'S25',
  ownerUserId: 'owner',
  transport: 'tcp',
  createdAt: '2026-01-01T12:00:00Z',
  remembered: true,
  rememberedUntil: null,
  unattendedConnect: false,
  connection: { state: 'disconnected', attemptId: null, attachmentId: null, failure: null, observedAt: null }
}
const connectionHref = `/machines/external/${device.id}?view=connection`
const withState = (state: ExternalDevice['connection']['state']): ExternalDevice => ({
  ...device,
  connection: { ...device.connection, state, attemptId: '00000000-0000-4000-8000-000000000001' }
})

beforeEach(() => {
  send.mockReset()
  router.push.mockReset()
  router.refresh.mockReset()
})

it('connects a disconnected device from the screen pane and shows a remembered device in place', async () => {
  send.mockResolvedValue({
    ...withState('ready'),
    connection: { ...withState('ready').connection, attachmentId: '00000000-0000-4000-8000-000000000003' }
  })
  render(
    <ExternalViewerPane
      device={device}
      canUse
      canConnect
    />
  )
  expect(screen.getByRole('link', { name: 'Connection details' })).toHaveAttribute('href', connectionHref)
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  await waitFor(() => expect(router.refresh).toHaveBeenCalled())
  expect(send).toHaveBeenCalledWith(`/api/bff/devices/external/${device.id}`, { action: 'connect' })
  expect(router.push).not.toHaveBeenCalled()
})

it('continues on Connection when the device still needs verification', async () => {
  send.mockResolvedValue(withState('awaiting_verification'))
  render(
    <ExternalViewerPane
      device={{ ...device, connection: { ...device.connection, state: 'offline' } }}
      canUse
      canConnect
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  await waitFor(() => expect(router.push).toHaveBeenCalledWith(connectionHref))
})

it('keeps the pane and explains a failed connect', async () => {
  send.mockRejectedValue(
    new ActionResultError({
      message: 'The ADB broker is unavailable.',
      code: 'validation',
      requestId: 'request',
      status: 503
    })
  )
  render(
    <ExternalViewerPane
      device={device}
      canUse
      canConnect
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The ADB broker is unavailable.')
  expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled()
  expect(router.push).not.toHaveBeenCalled()
})

it.each([
  ['on the Connection tab', { onConnectionTab: true }],
  ['while external devices are off', { canConnect: false }],
  ['for someone who cannot use the device', { canUse: false }]
])('offers no Connect button %s', (_case, props) => {
  render(
    <ExternalViewerPane
      device={device}
      canUse
      canConnect
      {...props}
    />
  )
  expect(screen.queryByRole('button', { name: 'Connect' })).not.toBeInTheDocument()
})

it('offers no Connect button while a connection is under way', () => {
  render(
    <ExternalViewerPane
      device={withState('connecting')}
      canUse
      canConnect
    />
  )
  expect(screen.queryByRole('button', { name: 'Connect' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Connection details' })).toBeInTheDocument()
})
