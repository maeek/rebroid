import { expect, it, vi } from 'vitest'
import { GET } from '@/app/api/device-icons/[id]/route'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { applicationPreview } from '@/shared/testing/application-preview'
import { readStoredAppIcon } from './store'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { getApplication: vi.fn() }
}))
vi.mock('./store', () => ({ readStoredAppIcon: vi.fn() }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))

const readIcon = () =>
  GET(new Request('https://example.test'), { params: Promise.resolve({ id: applicationPreview.id }) })

it('rejects a missing session before any catalog or icon lookup', async () => {
  vi.mocked(getCurrentUserContext).mockRejectedValueOnce(
    new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
  )
  expect((await readIcon()).status).toBe(401)
  expect(getCurrentUserContext).toHaveBeenCalledWith('api')
  expect(orchestratorAppCatalogClient.getApplication).not.toHaveBeenCalled()
  expect(readStoredAppIcon).not.toHaveBeenCalled()
})

it('reports storage failures as server errors rather than a missing icon', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({ ownerUserId: 'owner', isPlatformAdmin: false } as Awaited<
    ReturnType<typeof getCurrentUserContext>
  >)
  vi.mocked(orchestratorAppCatalogClient.getApplication).mockResolvedValue({
    ...applicationPreview,
    ownerUserId: 'owner'
  })
  vi.mocked(readStoredAppIcon).mockRejectedValueOnce(new Error('EACCES /data/device-icons'))
  const response = await readIcon()
  expect(response.status).toBe(500)
  expect(JSON.stringify(await response.json())).not.toContain('EACCES')
})

it.each([
  ['owner', false, 200],
  ['other', false, 404],
  ['other', true, 200]
] as const)('checks icon visibility for %s (administrator %s)', async (ownerUserId, isPlatformAdmin, status) => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({ ownerUserId, isPlatformAdmin } as Awaited<
    ReturnType<typeof getCurrentUserContext>
  >)
  vi.mocked(orchestratorAppCatalogClient.getApplication).mockResolvedValue({
    ...applicationPreview,
    ownerUserId: 'owner'
  })
  vi.mocked(readStoredAppIcon).mockResolvedValue({ buffer: Buffer.from([1]), mimeType: 'image/png' })
  expect((await readIcon()).status).toBe(status)
  expect(readStoredAppIcon).toHaveBeenCalledTimes(status === 200 ? 1 : 0)
})
