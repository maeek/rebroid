import { expect, it, vi } from 'vitest'
import { requireAdmin } from './authorization'
import { getSession } from './session'

vi.mock('./session', () => ({ getSession: vi.fn() }))

type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>

it('distinguishes expired sessions, non-admin accounts and admin access for APIs', async () => {
  vi.mocked(getSession).mockResolvedValue(null)
  await expect(requireAdmin('api')).rejects.toMatchObject({ code: 'unauthenticated', status: 401 })

  const identity = { userId: 'user', sessionId: 'session', sessionVersion: 1 }
  const user = { id: 'user', isPlatformAdmin: false } as Session['user']
  vi.mocked(getSession).mockResolvedValue({ user, identity })
  await expect(requireAdmin('api')).rejects.toMatchObject({ code: 'forbidden', status: 403 })
  await expect(requireAdmin()).rejects.toHaveProperty('digest', expect.stringContaining('/machines'))
  vi.mocked(getSession).mockResolvedValue({ user: { ...user, isPlatformAdmin: true }, identity })
  await expect(requireAdmin('api')).resolves.toMatchObject({ id: 'user', isPlatformAdmin: true })
})
