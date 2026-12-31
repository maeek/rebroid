import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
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

beforeEach(() => {
  send.mockReset()
  router.push.mockReset()
  router.refresh.mockReset()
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
