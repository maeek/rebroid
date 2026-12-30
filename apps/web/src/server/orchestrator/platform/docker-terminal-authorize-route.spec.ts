import { dockerTerminalAuthorizationHeaders } from '@rebroid/core/access/headers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/internal/docker-terminal/authorize/route'
import { recordAuditEvent } from '@/server/audit/events'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { hasInternalSecret } from '@/server/auth/internal-secret'

vi.mock('@/server/auth/account-sessions', () => ({ isCurrentAccountSession: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), getCurrentSessionIdentity: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn(), recordAuditEventNow: vi.fn() }))
vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: vi.fn() }))

const request = new Request('http://web/api/internal/docker-terminal/authorize')
const identity = { userId: 'account', sessionId: 'session', sessionVersion: 0, authEpoch: 'epoch' }

describe('container terminal authorization', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(hasInternalSecret).mockReturnValue(true)
    vi.mocked(getCurrentSessionIdentity).mockResolvedValue(identity)
    vi.mocked(isCurrentAccountSession).mockReturnValue(true)
  })

  it('requires the private service credential', async () => {
    vi.mocked(hasInternalSecret).mockReturnValue(false)
    expect((await GET(request)).status).toBe(401)
    expect(getCurrentUser).not.toHaveBeenCalled()
  })

  it('grants Administrators access without a stored permission and rejects custom group grants', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: identity.userId,
      isPlatformAdmin: true,
      effectivePermissions: {}
    } as Awaited<ReturnType<typeof getCurrentUser>>)
    const allowed = await GET(request)
    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toEqual({ userId: identity.userId, accountSessionId: identity.sessionId })

    vi.mocked(getCurrentUser).mockResolvedValue({
      id: identity.userId,
      isPlatformAdmin: false,
      effectivePermissions: { 'docker:open-terminal': true }
    } as unknown as Awaited<ReturnType<typeof getCurrentUser>>)
    expect((await GET(request)).status).toBe(403)
  })

  it('refuses a sign-in that ended', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: identity.userId,
      isPlatformAdmin: true
    } as Awaited<ReturnType<typeof getCurrentUser>>)
    vi.mocked(isCurrentAccountSession).mockReturnValue(false)
    expect((await GET(request)).status).toBe(403)
  })

  it('records an account without the right to a terminal when it asks for one, and not on later checks', async () => {
    const containerId = 'c'.repeat(64)
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: identity.userId,
      username: 'ada',
      isPlatformAdmin: false,
      effectivePermissions: {}
    } as Awaited<ReturnType<typeof getCurrentUser>>)
    expect((await GET(request)).status).toBe(403)
    expect(recordAuditEvent).not.toHaveBeenCalled()

    const opening = new Request(request, { headers: { [dockerTerminalAuthorizationHeaders.container]: containerId } })
    expect((await GET(opening)).status).toBe(403)
    expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith({
      actorUserId: identity.userId,
      actorLabel: 'ada',
      category: 'docker',
      action: 'docker.container.terminal.open',
      resourceType: 'docker_container',
      resourceId: containerId,
      outcome: 'failure',
      details: { reason: 'permission' }
    })
  })

  it('does not answer a failed read with a refusal, which would end an open terminal', async () => {
    vi.mocked(getCurrentSessionIdentity).mockRejectedValue(new Error('The database is locked'))
    await expect(GET(request)).rejects.toThrow('The database is locked')
  })
})
