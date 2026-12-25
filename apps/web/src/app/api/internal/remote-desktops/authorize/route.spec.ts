import { remoteDesktopAuthorizationHeaders } from '@rebroid/core/access/headers'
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

const accountSessionId = '5f2c8d1e-7a3b-4c4d-8e5f-6a7b8c9d0e1f'
const identity = { userId: 'account', sessionId: accountSessionId, sessionVersion: 0, authEpoch: 'epoch' }

const ask = (changes: Record<string, string | undefined> = {}) => {
  const all: Record<string, string | undefined> = {
    [remoteDesktopAuthorizationHeaders.user]: identity.userId,
    [remoteDesktopAuthorizationHeaders.accountSession]: accountSessionId,
    [remoteDesktopAuthorizationHeaders.desktop]: '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e01',
    ...changes
  }
  const headers = Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== undefined)
  return GET(new Request('http://web/api/internal/remote-desktops/authorize', { headers }))
}

const account = (names: string[], isPlatformAdmin = false) => ({
  id: identity.userId,
  isPlatformAdmin,
  effectivePermissions: Object.fromEntries(names.map(name => [`remote-desktops:${name}`, true]))
})
const features = (effective: boolean) => ({ features: [{ key: 'feature.remote-desktops', effective }] })

describe('remote desktop authorization', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.hasInternalSecret.mockReturnValue(true)
    mocks.getCurrentSessionIdentity.mockResolvedValue(identity)
    mocks.isCurrentAccountSession.mockReturnValue(true)
    mocks.hasPendingViewerRevocation.mockReturnValue(false)
    mocks.loadFeatureFlags.mockResolvedValue(features(true))
    mocks.getCurrentUser.mockResolvedValue(account(['view', 'open']))
  })

  it('requires the private service credential', async () => {
    mocks.hasInternalSecret.mockReturnValue(false)
    expect((await ask()).status).toBe(401)
    expect(mocks.getCurrentUser).not.toHaveBeenCalled()
  })

  it.each([
    ['no user', { [remoteDesktopAuthorizationHeaders.user]: undefined }],
    ['no sign-in', { [remoteDesktopAuthorizationHeaders.accountSession]: undefined }],
    ['no remote desktop', { [remoteDesktopAuthorizationHeaders.desktop]: undefined }],
    ['a remote desktop that is not a UUID', { [remoteDesktopAuthorizationHeaders.desktop]: 'office' }]
  ])('answers 400 with %s', async (_name, headers) => {
    expect((await ask(headers)).status).toBe(400)
    expect(mocks.getCurrentUser).not.toHaveBeenCalled()
  })

  it('names the account, its sign-in and what it sees, with nothing cached', async () => {
    const response = await ask()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ userId: 'account', accountSessionId, open: true, scope: 'owner' })

    mocks.getCurrentUser.mockResolvedValue(account([], true))
    expect(await (await ask()).json()).toMatchObject({ scope: 'all' })
  })

  it.each([
    ['another account', () => ask({ [remoteDesktopAuthorizationHeaders.user]: 'someone-else' })],
    [
      'another sign-in of the account',
      () => ask({ [remoteDesktopAuthorizationHeaders.accountSession]: 'a0000000-0000-4000-8000-000000000002' })
    ],
    [
      'an account without the permission',
      () => {
        mocks.getCurrentUser.mockResolvedValue(account(['view', 'create']))
        return ask()
      }
    ],
    [
      'a sign-in that is no longer current',
      () => {
        mocks.isCurrentAccountSession.mockReturnValue(false)
        return ask()
      }
    ],
    [
      'an account whose sessions are being revoked',
      () => {
        mocks.hasPendingViewerRevocation.mockImplementation((_id, kind) => kind === 'remote-desktop')
        return ask()
      }
    ],
    [
      'everybody while the feature is off',
      () => {
        mocks.loadFeatureFlags.mockResolvedValue(features(false))
        return ask()
      }
    ]
  ])('refuses %s', async (_name, refused) => {
    expect((await refused()).status).toBe(403)
  })

  it('does not take a failed read for a refusal', async () => {
    mocks.loadFeatureFlags.mockResolvedValue(null)
    expect((await ask()).status).toBe(503)
    const failure = new Error('NEXT_REDIRECT or a database error')
    mocks.getCurrentUser.mockRejectedValue(failure)
    await expect(ask()).rejects.toBe(failure)
  })
})
