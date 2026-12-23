import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { externalDeviceClient as client } from './client'
import type { ExternalDevice } from '@/shared/contracts/external-device'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))

const id = '6f1c2f43-2a5c-4f0e-9a4f-0d3c6b1e2a11'
const attachmentId = '0b8f7b1e-6d2c-4c1a-8f8e-2f1d3a4b5c6d'
const actor = { userId: 'user-1', administrator: false }
const device: ExternalDevice = {
  kind: 'external',
  id,
  name: 'Pixel',
  ownerUserId: 'user-1',
  transport: 'tcp',
  connection: {
    displaySize: { width: 1080, height: 2340 },
    state: 'ready',
    failure: null,
    attemptId: id,
    attachmentId,
    observedAt: null
  },
  createdAt: '2026-12-01T10:00:00.000Z',
  remembered: false,
  rememberedUntil: null,
  unattendedConnect: false
}
const invalid = 'The orchestrator returned an invalid response.'
const fetchMock = vi.fn()
const answer = (body: unknown) => fetchMock.mockImplementation(() => Promise.resolve(Response.json(body)))

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

it('reads devices with their connection', async () => {
  answer([device])
  await expect(client.list(actor)).resolves.toEqual([device])
})

it('refuses a device whose connection does not match the contract', async () => {
  answer({ ...device, connection: {} })
  await expect(client.get(id, actor)).rejects.toThrow(invalid)
})

it('sends the viewer request and refuses a session without the size of its display', async () => {
  const session = {
    id: attachmentId,
    viewerPath: '/external-display/viewer/display?session=1',
    audioSupported: true,
    display: 'dex',
    displaySize: { width: 1920, height: 1080, dpi: 160 }
  }
  const input = { attachmentId, grants: ['control' as const], display: 'dex' as const }
  answer(session)
  await expect(client.viewer(id, input, actor)).resolves.toEqual(session)
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
  expect(new URL(url).pathname).toBe(`/api/v1/devices/external/${id}/viewer`)
  expect(JSON.parse(init.body as string)).toEqual(input)

  answer({ ...session, displaySize: {} })
  await expect(client.viewer(id, input, actor)).rejects.toThrow(invalid)
})
