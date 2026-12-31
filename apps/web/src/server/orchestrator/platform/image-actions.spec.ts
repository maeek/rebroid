import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as cancelBuildJob } from '@/app/api/bff/platform/image-builds/[jobId]/cancel/route'
import { GET as readBuildJob } from '@/app/api/bff/platform/image-builds/[jobId]/route'
import { DELETE as clearCache } from '@/app/api/bff/platform/image-builds/gapps/cache/route'
import { POST as startBuild } from '@/app/api/bff/platform/image-builds/gapps/route'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { clearGappsCache, startGappsBuild } from '@/server/platform/image-build-service'
import { requireFeature } from '../features'
import { orchestratorPlatformClient } from './client'
import {
  createImageBuildRecipeAction,
  pullPlatformImageAction,
  removeImageBuildContextFileAction,
  startImageBuildAction
} from './image-actions'
import type { ContainerImageRecipeInput } from '@/shared/contracts/platform'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../shared', () => ({ revalidateOrchestratorPages: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: {
    createImageBuildRecipe: vi.fn(),
    removeImageBuildContextFile: vi.fn(),
    startImageBuild: vi.fn(),
    startPlatformImagePull: vi.fn(),
    getPlatformImage: vi.fn(),
    startGappsBuild: vi.fn(),
    clearGappsCache: vi.fn()
  }
}))

const recipe: ContainerImageRecipeInput = {
  name: 'Example',
  targetImage: 'example:test',
  baseImage: 'example:base',
  runtimeKind: 'generic',
  gmsMode: 'none',
  signatureSpoofing: 'not_applicable',
  dockerfile: 'FROM example:base'
}
beforeEach(() => vi.resetAllMocks())

it.each([
  ['POST', startBuild],
  ['DELETE', clearCache]
] as const)('checks administrator access before reading the GApps %s body', async (method, handle) => {
  for (const [status, code] of [
    [401, 'unauthenticated'],
    [403, 'forbidden']
  ] as const) {
    vi.mocked(requireAdmin).mockRejectedValueOnce(new PublicActionError('Access denied.', { status, code }))
    const request = new Request('https://example.test', { method, body: '{}' })
    expect((await handle(request)).status).toBe(status)
    expect(request.bodyUsed).toBe(false)
  }
  expect(requireFeature).not.toHaveBeenCalled()
  expect(orchestratorPlatformClient.startGappsBuild).not.toHaveBeenCalled()
  expect(orchestratorPlatformClient.clearGappsCache).not.toHaveBeenCalled()
})

it.each([readBuildJob, cancelBuildJob])('accepts only generated job IDs before dispatch', async handle => {
  const response = await handle(new Request('https://example.test'), { params: Promise.resolve({ jobId: 'invalid' }) })
  expect(response.status).toBe(400)
})

it.each([
  ['startGappsBuild', () => startGappsBuild({ androidVersion: '15', targetImage: 'example:play' })],
  ['clearGappsCache', () => clearGappsCache('15')]
] as const)('requires the API administrator before checking the GApps feature for %s', async (method, invoke) => {
  vi.mocked(requireAdmin).mockRejectedValueOnce(new PublicActionError('Forbidden', { code: 'forbidden', status: 403 }))
  await expect(invoke()).rejects.toMatchObject({ status: 403 })
  expect(requireAdmin).toHaveBeenCalledWith('api')
  expect(requireFeature).not.toHaveBeenCalled()
  vi.mocked(requireFeature).mockRejectedValueOnce(
    new PublicActionError('Unavailable', { code: 'not_found', status: 404 })
  )
  await expect(invoke()).rejects.toMatchObject({ status: 404 })
  expect(requireFeature).toHaveBeenCalledWith('feature.image-builder', 'api')
  expect(orchestratorPlatformClient[method]).not.toHaveBeenCalled()
})

it.each([
  ['createImageBuildRecipe', () => createImageBuildRecipeAction(recipe)],
  ['removeImageBuildContextFile', () => removeImageBuildContextFileAction('context')],
  ['startImageBuild', () => startImageBuildAction(recipe)]
] as const)('checks administrator access before reading features for %s', async (method, invoke) => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))
  expect((await invoke()).ok).toBe(false)
  expect(requireFeature).not.toHaveBeenCalled()
  expect(orchestratorPlatformClient[method]).not.toHaveBeenCalled()

  vi.mocked(requireAdmin).mockReset()
  vi.mocked(requireFeature).mockRejectedValue(new Error('Feature unavailable'))
  expect((await invoke()).ok).toBe(false)
  expect(requireFeature).toHaveBeenCalledWith('feature.image-builder')
  expect(orchestratorPlatformClient[method]).not.toHaveBeenCalled()
})

describe('pulling an image', () => {
  const remoteHostId = '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01'
  const image = 'docker.io/alpine:3'

  beforeEach(() => {
    vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
      ReturnType<typeof requireAdmin>
    >)
  })

  it.each(['local', remoteHostId])('pulls it on host %s', async hostId => {
    await expect(pullPlatformImageAction({ registry: 'docker-hub', draft: 'alpine:3', hostId })).resolves.toMatchObject(
      { ok: true }
    )
    expect(orchestratorPlatformClient.startPlatformImagePull).toHaveBeenCalledExactlyOnceWith(hostId, image, 'admin')
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'docker.image.pull', resourceId: image, details: { hostId } })
    )
  })

  it('refuses a host that cannot exist before any request', async () => {
    await expect(
      pullPlatformImageAction({ registry: 'docker-hub', draft: 'alpine:3', hostId: 'attic' })
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(orchestratorPlatformClient.startPlatformImagePull).not.toHaveBeenCalled()
  })
})
