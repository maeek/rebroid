import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorPlatformClient } from './client'
import {
  removePlatformContainersAction,
  startPlatformContainersAction,
  stopPlatformContainersAction
} from './container-actions'
import { removePlatformImagesAction } from './image-actions'
import { removePlatformNetworksAction } from './network-actions'
import { removePlatformVolumesAction } from './volume-actions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../shared', () => ({ revalidateOrchestratorPages: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: {
    startPlatformContainer: vi.fn(),
    stopPlatformContainer: vi.fn(),
    removePlatformContainer: vi.fn(),
    removePlatformImage: vi.fn(),
    removePlatformNetwork: vi.fn(),
    removePlatformVolume: vi.fn()
  }
}))

const remoteHostId = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'

const onThisHost = (id: string) => ({ hostId: 'local', id })
const twoOnThisHost = [onThisHost('a'), onThisHost('b')]

const actions = [
  ['startPlatformContainer', startPlatformContainersAction],
  ['stopPlatformContainer', stopPlatformContainersAction],
  ['removePlatformContainer', removePlatformContainersAction],
  ['removePlatformImage', removePlatformImagesAction],
  ['removePlatformNetwork', removePlatformNetworksAction],
  ['removePlatformVolume', removePlatformVolumesAction]
] as const

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
})

it.each(actions)('gives each item of %s its own result when Docker is turned off', async (method, action) => {
  vi.mocked(orchestratorPlatformClient[method]).mockRejectedValue(
    new OrchestratorRequestError('Docker is turned off.', 404)
  )
  await expect(action(twoOnThisHost)).resolves.toMatchObject({
    ok: true,
    data: [
      { ok: false, error: { code: 'not_found' } },
      { ok: false, error: { code: 'not_found' } }
    ]
  })
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

it.each(actions)('checks administrator access for each item of %s', async (method, action) => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  await expect(action(twoOnThisHost)).resolves.toMatchObject({ ok: true, data: [{ ok: false }, { ok: false }] })
  expect(orchestratorPlatformClient[method]).not.toHaveBeenCalled()
})

it.each(actions)('runs %s for equal ids on two hosts and audits each host', async (method, action) => {
  vi.mocked(orchestratorPlatformClient[method]).mockResolvedValue({} as never)
  await expect(
    action([
      { hostId: 'local', id: 'same' },
      { hostId: remoteHostId, id: 'same' }
    ])
  ).resolves.toMatchObject({ data: [{ ok: true }, { ok: true }] })
  expect(vi.mocked(orchestratorPlatformClient[method]).mock.calls.map(([hostId, id]) => [hostId, id])).toEqual([
    ['local', 'same'],
    [remoteHostId, 'same']
  ])
  expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event)).toEqual([
    expect.objectContaining({ resourceId: 'same', details: expect.objectContaining({ hostId: 'local' }) }),
    expect.objectContaining({ resourceId: 'same', details: expect.objectContaining({ hostId: remoteHostId }) })
  ])
})

it.each(actions)('refuses an id without its host before %s asks anyone', async (method, action) => {
  await expect(action(['a', { id: 'b' }] as never)).resolves.toMatchObject({
    data: [
      { ok: false, error: { code: 'validation' } },
      { ok: false, error: { code: 'validation' } }
    ]
  })
  expect(orchestratorPlatformClient[method]).not.toHaveBeenCalled()
  expect(requireAdmin).not.toHaveBeenCalled()
})

it.each(actions)('refuses a host that cannot exist before %s asks anyone', async (method, action) => {
  await expect(
    action([
      { hostId: 'attic', id: 'a' },
      { hostId: '', id: 'b' }
    ])
  ).resolves.toMatchObject({
    data: [
      { ok: false, error: { code: 'validation' } },
      { ok: false, error: { code: 'validation' } }
    ]
  })
  expect(orchestratorPlatformClient[method]).not.toHaveBeenCalled()
  expect(requireAdmin).not.toHaveBeenCalled()
})

it('says that a change on another host may have been made when its answer was lost', async () => {
  const message = 'The host did not answer, so the change may have been made. Refresh to see the current state.'
  vi.mocked(orchestratorPlatformClient.stopPlatformContainer).mockRejectedValue(
    new OrchestratorRequestError(message, 503, 'request', { code: 'unavailable' })
  )
  await expect(stopPlatformContainersAction([{ hostId: remoteHostId, id: 'db' }])).resolves.toMatchObject({
    data: [{ ok: false, error: { message, code: 'upstream_unavailable' } }]
  })
  expect(orchestratorPlatformClient.stopPlatformContainer).toHaveBeenCalledOnce()
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

it('removes images one at a time, in order and without force', async () => {
  let running = 0
  vi.mocked(orchestratorPlatformClient.removePlatformImage).mockImplementation(async (_hostId, id) => {
    expect(++running).toBe(1)
    await new Promise(resolve => setTimeout(resolve))
    running--
    return { id, removed: true }
  })
  await expect(removePlatformImagesAction(['child', 'parent', 'other'].map(onThisHost))).resolves.toMatchObject({
    data: [{ ok: true }, { ok: true }, { ok: true }]
  })
  expect(vi.mocked(orchestratorPlatformClient.removePlatformImage).mock.calls).toEqual([
    ['local', 'child', false],
    ['local', 'parent', false],
    ['local', 'other', false]
  ])
  expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.resourceId)).toEqual([
    'child',
    'parent',
    'other'
  ])
})
