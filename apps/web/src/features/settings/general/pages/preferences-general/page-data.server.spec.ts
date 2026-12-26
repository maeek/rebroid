import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getPreferencesSecurityPageData } from '@/features/settings/security/pages/preferences-security/page-data.server'
import { getCurrentSessionIdentity, getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { listActiveAccountSessions } from '@/server/persistence/account-sessions-repository'
import { getWebSettings } from '@/server/web-settings/store'
import { getPreferencesGeneralPageData } from './page-data.server'

vi.mock('@/server/auth/authorization', () => ({
  getCurrentSessionIdentity: vi.fn(),
  getCurrentUser: vi.fn(),
  requireAdmin: vi.fn()
}))
vi.mock('@/server/persistence/account-sessions-repository', () => ({ listActiveAccountSessions: vi.fn() }))
vi.mock('@/server/persistence/api-tokens-repository', () => ({ listPersonalApiTokens: () => [] }))
vi.mock('@/server/web-settings/store', () => ({ getWebSettings: vi.fn() }))
vi.mock('@/server/persistence/account-policy-repository', () => ({
  readAccountPolicy: () => ({ usersEditAvatar: true, apiTokenMaxExpiryDays: 365, mfaRequirement: 'optional' })
}))

describe('preferences and console settings scope', () => {
  beforeEach(() => vi.resetAllMocks())

  it.each([false, true])('loads only personal data for preferences (administrator: %s)', async isPlatformAdmin => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      name: 'Operator',
      avatarDataUrl: null,
      accentColor: 'blue',
      locale: 'pl',
      localeSource: 'user',
      mfaEnabled: true,
      effectivePermissions: {},
      isPlatformAdmin
    } as Awaited<ReturnType<typeof getCurrentUser>>)
    vi.mocked(getCurrentSessionIdentity).mockResolvedValue({
      userId: 'operator',
      sessionId: 'browser-session',
      sessionVersion: 1,
      authEpoch: 'epoch'
    })
    vi.mocked(listActiveAccountSessions).mockReturnValue([])
    expect(await getPreferencesGeneralPageData()).toEqual({
      user: {
        name: 'Operator',
        avatarDataUrl: null,
        accentColor: 'blue',
        locale: 'pl',
        localeSource: 'user',
        canEditAvatar: true
      }
    })
    expect(await getPreferencesSecurityPageData()).toEqual({
      mfaEnabled: true,
      mfaRequired: false,
      tokenMaxExpiryDays: 365,
      sessions: [],
      apiTokens: [],
      savedSignIns: false,
      tokenScopes: []
    })
    expect(listActiveAccountSessions).toHaveBeenCalledWith('operator', 'browser-session')
    expect(getWebSettings).not.toHaveBeenCalled()
    expect(requireAdmin).not.toHaveBeenCalled()
  })
})
