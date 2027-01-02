import { accountGroupsHeader } from '@rebroid/core/access/headers'
import { runtimeQuotaHeaders } from '@rebroid/core/machines/runtime-quota'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

const mocks = vi.hoisted(() => ({ hasInternalSecret: vi.fn(), getUserById: vi.fn() }))

vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById: mocks.getUserById } }))

const limitFor = (owner: string) =>
  GET(
    new Request(`http://127.0.0.1:3101/api/internal/owners/open-device-limit?ownerUserId=${encodeURIComponent(owner)}`)
  )

beforeEach(() => {
  vi.resetAllMocks()
  mocks.hasInternalSecret.mockReturnValue(true)
})

describe('owner open-device limit', () => {
  it('rejects callers without the internal secret', async () => {
    mocks.hasInternalSecret.mockReturnValue(false)
    expect((await limitFor('owner')).status).toBe(401)
    expect(mocks.getUserById).not.toHaveBeenCalled()
  })

  it('returns the owner’s effective open-device limit', async () => {
    mocks.getUserById.mockResolvedValue({
      id: 'owner',
      groupIds: ['lab', 'studio'],
      effectiveQuotas: { maxOpenApps: 2, maxSessionSeconds: null }
    })
    const response = await limitFor('owner')
    expect(response.status).toBe(204)
    expect(response.headers.get(runtimeQuotaHeaders.maxOpenApps)).toBe('2')
    expect(response.headers.get(accountGroupsHeader)).toBe('lab,studio')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(mocks.getUserById).toHaveBeenCalledWith('owner')
  })

  it('says unlimited when the owner has no limit', async () => {
    mocks.getUserById.mockResolvedValue({
      id: 'owner',
      groupIds: [],
      effectiveQuotas: { maxOpenApps: null, maxSessionSeconds: null }
    })
    expect((await limitFor('owner')).headers.get(runtimeQuotaHeaders.maxOpenApps)).toBe('unlimited')
  })

  it('answers 404 for an unknown owner and 400 for a malformed one', async () => {
    mocks.getUserById.mockResolvedValue(null)
    expect((await limitFor('gone')).status).toBe(404)
    expect((await limitFor('')).status).toBe(400)
  })
})
