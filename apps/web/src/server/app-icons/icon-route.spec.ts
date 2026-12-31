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
