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
  await expect(action(['a', 'b'])).resolves.toMatchObject({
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
  await expect(action(['a', 'b'])).resolves.toMatchObject({ ok: true, data: [{ ok: false }, { ok: false }] })
  expect(orchestratorPlatformClient[method]).not.toHaveBeenCalled()
})

it('removes images one at a time, in order and without force', async () => {
  let running = 0
  vi.mocked(orchestratorPlatformClient.removePlatformImage).mockImplementation(async id => {
    expect(++running).toBe(1)
    await new Promise(resolve => setTimeout(resolve))
    running--
    return { id, removed: true }
  })
  await expect(removePlatformImagesAction(['child', 'parent', 'other'])).resolves.toMatchObject({
    data: [{ ok: true }, { ok: true }, { ok: true }]
  })
  expect(vi.mocked(orchestratorPlatformClient.removePlatformImage).mock.calls).toEqual([
    ['child', false],
    ['parent', false],
    ['other', false]
  ])
  expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.resourceId)).toEqual([
    'child',
    'parent',
    'other'
  ])
})
