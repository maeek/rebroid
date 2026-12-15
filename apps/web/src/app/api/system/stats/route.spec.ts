import { beforeEach, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getSystemStats } from '@/server/platform/system-stats'
import { GET } from './route'

vi.mock('@/server/auth/authorization', async () => ({
  getCurrentUser: vi.fn(),
  assertPlatformAdmin: (await import('@/server/auth/permission-errors')).assertPlatformAdmin
}))
vi.mock('@/server/platform/system-stats', () => ({ getSystemStats: vi.fn() }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))

type User = Awaited<ReturnType<typeof getCurrentUser>>

beforeEach(() => vi.clearAllMocks())

it('returns raw stats to administrators', async () => {
  vi.mocked(getCurrentUser).mockResolvedValueOnce({ isPlatformAdmin: true } as User)
  vi.mocked(getSystemStats).mockReturnValueOnce({ cpu: 1 } as unknown as ReturnType<typeof getSystemStats>)
  const response = await GET()
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  await expect(response.json()).resolves.toEqual({ cpu: 1 })
})

it('answers API errors instead of redirecting', async () => {
  vi.mocked(getCurrentUser).mockRejectedValueOnce(
    new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
  )
  expect((await GET()).status).toBe(401)
  expect(getCurrentUser).toHaveBeenCalledWith('api')

  vi.mocked(getCurrentUser).mockResolvedValueOnce({ isPlatformAdmin: false } as User)
  const forbidden = await GET()
  expect(forbidden.status).toBe(403)
  expect(getSystemStats).not.toHaveBeenCalled()
})
