import { vmConsoleAuthorizationHeaders } from '@rebroid/core/access/headers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getCurrentSessionIdentity: vi.fn(),
  hasInternalSecret: vi.fn(),
  isCurrentAccountSession: vi.fn(),
  hasPendingViewerRevocation: vi.fn(),
  loadFeatureFlags: vi.fn()
}))

vi.mock('@/server/auth/authorization', () => ({
  getCurrentUser: mocks.getCurrentUser,
  getCurrentSessionIdentity: mocks.getCurrentSessionIdentity
}))
vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/auth/account-sessions', () => ({ isCurrentAccountSession: mocks.isCurrentAccountSession }))
vi.mock('@/server/persistence/web-maintenance-repository', () => ({
  hasPendingViewerRevocation: mocks.hasPendingViewerRevocation
}))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: mocks.loadFeatureFlags }))

const identity = { userId: 'account', sessionId: 'session-1', sessionVersion: 0, authEpoch: 'epoch' }
const machine = 'a0000000-0000-4000-8000-000000000002'

const ask = (headers: Record<string, string | undefined> = {}) => {
  const all: Record<string, string | undefined> = {
    [vmConsoleAuthorizationHeaders.user]: identity.userId,
    [vmConsoleAuthorizationHeaders.host]: 'host-1',
    [vmConsoleAuthorizationHeaders.machine]: machine,
    ...headers
  }
  return GET(
    new Request('http://web/api/internal/vm-console/authorize', {
      headers: Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined)) as Record<
        string,
        string
      >
    })
  )
}

const account = (permissions: Record<string, boolean>, id = identity.userId) => ({
  id,
  isPlatformAdmin: false,
  effectivePermissions: permissions
})

const features = (effective: boolean) => ({
  features: [{ key: 'feature.virtual-machines', effective }]
})

describe('virtual machine console authorization', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.hasInternalSecret.mockReturnValue(true)
    mocks.getCurrentSessionIdentity.mockResolvedValue(identity)
    mocks.isCurrentAccountSession.mockReturnValue(true)
    mocks.hasPendingViewerRevocation.mockReturnValue(false)
    mocks.loadFeatureFlags.mockResolvedValue(features(true))
    mocks.getCurrentUser.mockResolvedValue(account({ 'virtual-machines:open-console': true }))
  })

  it('requires the private service credential', async () => {
    mocks.hasInternalSecret.mockReturnValue(false)

    expect((await ask()).status).toBe(401)
    expect(mocks.getCurrentUser).not.toHaveBeenCalled()
  })

  it.each([
    ['no user', { [vmConsoleAuthorizationHeaders.user]: undefined }],
    ['no host', { [vmConsoleAuthorizationHeaders.host]: undefined }],
    ['no machine', { [vmConsoleAuthorizationHeaders.machine]: undefined }],
    ['a machine that is not a UUID', { [vmConsoleAuthorizationHeaders.machine]: 'db' }]
  ])('answers 400 with %s', async (_name, headers) => {
    expect((await ask(headers)).status).toBe(400)
    expect(mocks.getCurrentUser).not.toHaveBeenCalled()
  })

  it('names the account, its session and what it may do, with nothing cached', async () => {
    mocks.getCurrentUser.mockResolvedValue(
      account({
        'virtual-machines:open-console': true,
        'virtual-machines:control-console': true,
        'virtual-machines:sync-console-clipboard': true
      })
    )

    const response = await ask()

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({
      userId: 'account',
      accountSessionId: 'session-1',
      capabilities: { control: true, clipboard: true }
    })
  })

  it('answers no capabilities for an account that can only open the console', async () => {
    expect(await (await ask()).json()).toMatchObject({ capabilities: { control: false, clipboard: false } })
  })

  it('gives no capability without the permission to open a console', async () => {
    mocks.getCurrentUser.mockResolvedValue(account({ 'virtual-machines:control-console': true }))

    expect((await ask()).status).toBe(403)
  })

  it('refuses another account than the session was minted for', async () => {
    expect((await ask({ [vmConsoleAuthorizationHeaders.user]: 'someone-else' })).status).toBe(403)
  })

  it('leaves the redirect of a signed-out browser and a failed account read to Next.js', async () => {
    const failure = new Error('NEXT_REDIRECT or a database error')
    mocks.getCurrentUser.mockRejectedValue(failure)

    await expect(ask()).rejects.toBe(failure)
  })

  it('refuses a session that is no longer current', async () => {
    mocks.isCurrentAccountSession.mockReturnValue(false)

    expect((await ask()).status).toBe(403)
  })

  it('refuses an account whose console sessions are being revoked', async () => {
    mocks.hasPendingViewerRevocation.mockReturnValue(true)

    expect((await ask()).status).toBe(403)
    expect(mocks.hasPendingViewerRevocation).toHaveBeenCalledWith('account', 'vm-console')
  })

  it('refuses while virtual machines are off', async () => {
    mocks.loadFeatureFlags.mockResolvedValue(features(false))

    expect((await ask()).status).toBe(403)
  })

  it('answers 503 while the feature list cannot be read', async () => {
    mocks.loadFeatureFlags.mockResolvedValue(null)

    expect((await ask()).status).toBe(503)
  })
})
