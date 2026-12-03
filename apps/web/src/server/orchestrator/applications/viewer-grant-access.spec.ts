import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentSessionIdentity } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { findActiveAccountSession } from '@/server/persistence/account-sessions-repository'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { revokeUserViewerSessions } from '@/server/users/revoke-viewer-sessions'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { orchestratorAutomationsClient } from '../automations/client'
import { requireFeature } from '../features'
import { requireOwnedRuntimeContext, getAccessibleApplication } from './actions/common/action-helpers'
import { orchestratorAppViewerClient } from './viewer-client'
import { issueViewerGrant, loadViewerPageApplication } from './viewer-grant-access'
import type { PublicUser } from '@/shared/contracts/auth-user'

vi.mock('@/server/auth/authorization', () => ({ getCurrentSessionIdentity: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById: vi.fn() } }))
vi.mock('@/server/persistence/account-sessions-repository', () => ({ findActiveAccountSession: vi.fn() }))
vi.mock('@/server/persistence/web-maintenance-repository', () => ({ hasPendingViewerRevocation: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeUserViewerSessions: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))
vi.mock('./actions/common/action-helpers', async importOriginal => ({
  ...(await importOriginal<typeof import('./actions/common/action-helpers')>()),
  requireOwnedRuntimeContext: vi.fn(),
  getAccessibleApplication: vi.fn(),
  ownedRuntimeMessage: 'Viewer access requires ownership.',
  ownedRuntimeControlMessage: 'Viewer control requires ownership.'
}))
vi.mock('./viewer-client', () => ({ orchestratorAppViewerClient: { getScrcpySession: vi.fn() } }))
vi.mock('../automations/client', () => ({ orchestratorAutomationsClient: { assertShortcutViewerTarget: vi.fn() } }))

const permissions = { 'applications:control-viewer': true, 'applications:sync-clipboard': true } as const
const account = {
  id: 'user',
  sessionVersion: 3,
  isPlatformAdmin: false,
  disabled: false,
  passwordChangeRequired: false,
  effectivePermissions: permissions,
  effectiveQuotas: defaultUserQuota
} as PublicUser

describe('viewer grant issuance', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getCurrentSessionIdentity).mockResolvedValue({
      userId: account.id,
      sessionId: 'current-session',
      sessionVersion: account.sessionVersion,
      authEpoch: 'current-epoch'
    })
    vi.mocked(findActiveAccountSession).mockReturnValue({ lastActiveAt: 0, passwordChangeRequired: 0 })
    vi.mocked(userService.getUserById).mockResolvedValue(account)
    vi.mocked(requireOwnedRuntimeContext).mockResolvedValue({
      ownerUserId: 'user',
      isPlatformAdmin: false,
      permissions,
      quotas: defaultUserQuota
    })
    vi.mocked(hasPendingViewerRevocation).mockReturnValue(false)
  })

  it.each(['main', 'virtual'] as const)(
    'derives the same capabilities and checks the current %s grant',
    async surface => {
      const mint = vi.fn().mockResolvedValue({ id: 'viewer' })
      await expect(issueViewerGrant('app', surface, mint)).resolves.toMatchObject({ grant: { id: 'viewer' } })
      expect(mint).toHaveBeenCalledExactlyOnceWith({ control: true, clipboard: true, screenshot: false })
      expect(requireFeature).toHaveBeenCalledTimes(surface === 'virtual' ? 1 : 0)
      expect(userService.getUserById).toHaveBeenCalledWith('user')
    }
  )

  it.each([
    null,
    { ...account, disabled: true },
    { ...account, passwordChangeRequired: true },
    { ...account, effectivePermissions: {} }
  ])('revokes the owner’s sessions and rejects a grant when its account access changes', async current => {
    vi.mocked(userService.getUserById).mockResolvedValue(current)
    await expect(issueViewerGrant('app', 'main', () => Promise.resolve({}))).rejects.toThrow('authorization changed')
    expect(revokeUserViewerSessions).toHaveBeenCalledExactlyOnceWith('user')
  })

  it.each(['main', 'virtual'] as const)(
    'withholds a %s grant when the initiating session changes during mint',
    async surface => {
      const entered = Promise.withResolvers<void>()
      const response = Promise.withResolvers<{ id: string }>()
      const pending = issueViewerGrant('app', surface, () => {
        entered.resolve()
        return response.promise
      })
      await entered.promise
      vi.mocked(userService.getUserById).mockResolvedValue({ ...account, sessionVersion: account.sessionVersion + 1 })
      response.resolve({ id: 'possibly-reused-viewer' })

      await expect(pending).rejects.toThrow('authorization changed')
      expect(revokeUserViewerSessions).not.toHaveBeenCalled()
    }
  )

  it('withholds a grant when the initiating session is revoked during mint', async () => {
    await expect(
      issueViewerGrant('app', 'main', () => {
        vi.mocked(findActiveAccountSession).mockReturnValue(undefined)
        return Promise.resolve({})
      })
    ).rejects.toThrow('authorization changed')
    expect(revokeUserViewerSessions).not.toHaveBeenCalled()
  })

  it('checks pending revocation before and after mint', async () => {
    const mint = vi.fn().mockResolvedValue({})
    vi.mocked(hasPendingViewerRevocation).mockReturnValue(true)
    await expect(issueViewerGrant('app', 'main', mint)).rejects.toThrow('Viewer access is being updated')
    expect(mint).not.toHaveBeenCalled()

    vi.mocked(hasPendingViewerRevocation).mockReturnValueOnce(false)
    await expect(issueViewerGrant('app', 'main', mint)).rejects.toThrow('Viewer access is being updated')
    expect(mint).toHaveBeenCalledTimes(1)
  })

  it('uses the page application read for grant admission and still rechecks the account after mint', async () => {
    const user = {
      ownerUserId: 'user',
      isPlatformAdmin: false,
      permissions: { ...permissions, 'applications:view-backend-details': true },
      quotas: defaultUserQuota
    }
    vi.mocked(getAccessibleApplication).mockResolvedValue({ app: { id: 'app', ownerUserId: 'user' } as never, user })
    vi.mocked(orchestratorAppViewerClient.getScrcpySession).mockResolvedValue({ applicationId: 'app' } as never)
    const opening = await loadViewerPageApplication('app')
    await expect(opening.openSession()).resolves.toMatchObject({ applicationId: 'app' })
    expect(getAccessibleApplication).toHaveBeenCalledExactlyOnceWith('app')
    expect(requireOwnedRuntimeContext).not.toHaveBeenCalled()
    expect(userService.getUserById).toHaveBeenCalledWith('user')

    vi.mocked(getAccessibleApplication).mockResolvedValue({ app: { id: 'app', ownerUserId: 'other' } as never, user })
    const foreign = await loadViewerPageApplication('app')
    await expect(foreign.openSession()).rejects.toThrow('Viewer access requires ownership')
    expect(orchestratorAppViewerClient.getScrcpySession).toHaveBeenCalledTimes(1)
  })

  it('withholds the shortcut viewer when the app restarts while its grant is being issued', async () => {
    const user = {
      ownerUserId: 'user',
      isPlatformAdmin: false,
      permissions: { ...permissions, 'applications:view-backend-details': true, 'automations:run': true },
      quotas: defaultUserQuota
    }
    vi.mocked(getAccessibleApplication).mockResolvedValue({ app: { id: 'app', ownerUserId: 'user' } as never, user })
    vi.mocked(userService.getUserById).mockResolvedValue({ ...account, effectivePermissions: user.permissions })
    vi.mocked(orchestratorAppViewerClient.getScrcpySession).mockResolvedValue({ applicationId: 'app' } as never)
    vi.mocked(orchestratorAutomationsClient.assertShortcutViewerTarget)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Runtime changed'))
    const opening = await loadViewerPageApplication('app')
    await expect(opening.openSession('run')).rejects.toThrow('Runtime changed')
    expect(orchestratorAutomationsClient.assertShortcutViewerTarget).toHaveBeenCalledTimes(2)
    expect(orchestratorAutomationsClient.assertShortcutViewerTarget).toHaveBeenLastCalledWith('user', 'run', 'app')
    expect(orchestratorAppViewerClient.getScrcpySession).toHaveBeenCalledTimes(1)
  })
})
