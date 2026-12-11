import { randomUUID } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/bff/devices/stop-impact/route'
import { getCurrentUser } from '@/server/auth/authorization'
import { emptyRequest } from '@/server/orchestrator/request'

vi.mock('server-only', () => ({}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/orchestrator/request', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/orchestrator/request')>()),
  emptyRequest: vi.fn()
}))

const ownerUserId = randomUUID()
const target = (mode: 'temporary' | 'persistent', recreateRequired = false) => ({
  id: randomUUID(),
  ownerUserId,
  runtime: { containerId: 'running-container' },
  status: { recreateRequired },
  storage: { profileMode: mode }
})
const post = (ids: string[]) =>
  POST(
    new Request('https://rebroid.example/api/bff/devices/stop-impact', {
      method: 'POST',
      body: JSON.stringify({ ids })
    })
  )

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: ownerUserId,
    isPlatformAdmin: true,
    effectivePermissions: { 'applications:stop': true }
  } as Awaited<ReturnType<typeof getCurrentUser>>)
})

it('identifies different data consequences in an owned bulk selection', async () => {
  const temporary = target('temporary')
  const persistent = target('persistent')
  const foreign = { ...temporary, id: randomUUID(), ownerUserId: randomUUID() }
  vi.mocked(emptyRequest)
    .mockResolvedValueOnce({ removeRuntimeOnStop: true })
    .mockResolvedValueOnce([temporary, persistent, foreign, target('temporary')])
  const response = await post([temporary.id, persistent.id, foreign.id])
  expect(emptyRequest).toHaveBeenCalledWith('/devices?ownerUserId=' + ownerUserId, expect.anything())
  const payload = (await response.json()) as { data: unknown }
  expect(payload.data).toEqual({ [temporary.id]: 'temporary-lost', [persistent.id]: 'persistent-kept' })
})

it.each([
  [false, false, 'runtime-kept'],
  [false, true, 'temporary-lost'],
  [undefined, false, 'unknown']
] as const)('reports cleanup=%s with replacement=%s as %s', async (cleanup, replacement, expected) => {
  const app = target('temporary', replacement)
  if (cleanup === undefined) vi.mocked(emptyRequest).mockRejectedValueOnce(new Error('Settings unavailable'))
  else vi.mocked(emptyRequest).mockResolvedValueOnce({ removeRuntimeOnStop: cleanup })
  vi.mocked(emptyRequest).mockResolvedValueOnce(app)
  const response = await post([app.id])
  const payload = (await response.json()) as { data: unknown }
  expect(payload.data).toEqual({ [app.id]: expected })
})

it('checks stop permission and validates the selection before reading upstream state', async () => {
  expect((await post(['invalid'])).status).toBe(400)
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: ownerUserId,
    effectivePermissions: {}
  } as Awaited<ReturnType<typeof getCurrentUser>>)
  expect((await post([randomUUID()])).status).toBe(403)
  expect(emptyRequest).not.toHaveBeenCalled()
})
