import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

const mocks = vi.hoisted(() => ({
  hasInternalSecret: vi.fn(),
  getCurrentUser: vi.fn(),
  requireFeature: vi.fn()
}))

vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: mocks.getCurrentUser }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: mocks.requireFeature }))

const url = 'http://127.0.0.1:3101/api/internal/virtual-machines/volume-upload/authorize'

beforeEach(() => {
  vi.resetAllMocks()
  mocks.hasInternalSecret.mockReturnValue(true)
  mocks.requireFeature.mockResolvedValue(undefined)
})

describe('volume upload authorization', () => {
  it('rejects callers without the internal secret', async () => {
    mocks.hasInternalSecret.mockReturnValue(false)
    expect((await GET(new Request(url))).status).toBe(401)
    expect(mocks.getCurrentUser).not.toHaveBeenCalled()
  })

  it('answers a platform administrator with an identity', async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: 'admin', name: 'Admin', isPlatformAdmin: true })
    const response = await GET(new Request(url))
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ userId: 'admin', label: 'Admin' })
  })

  it('denies other accounts, signed-out sessions and a disabled feature', async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: 'op', isPlatformAdmin: false })
    expect((await GET(new Request(url))).status).toBe(403)
    mocks.getCurrentUser.mockRejectedValue(new Error('signed out'))
    expect((await GET(new Request(url))).status).toBe(403)
    mocks.getCurrentUser.mockResolvedValue({ id: 'admin', isPlatformAdmin: true })
    mocks.requireFeature.mockRejectedValue(new Error('off'))
    expect((await GET(new Request(url))).status).toBe(403)
  })
})
