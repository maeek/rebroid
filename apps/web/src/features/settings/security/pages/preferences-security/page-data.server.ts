import { mfaLocked } from '@/server/auth/account-policy'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { listActiveAccountSessions } from '@/server/persistence/account-sessions-repository'
import { listPersonalApiTokens } from '@/server/persistence/api-tokens-repository'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { hasPermission } from '@/shared/permissions/permissions'

export const getPreferencesSecurityPageData = async () => {
  const [user, identity] = await Promise.all([getCurrentUser(), getCurrentSessionIdentity()])
  return {
    mfaEnabled: user.mfaEnabled,
    mfaRequired: mfaLocked(user),
    tokenMaxExpiryDays: readAccountPolicy().apiTokenMaxExpiryDays,
    apiTokens: listPersonalApiTokens(identity.userId),
    tokenScopes: hasPermission(user.effectivePermissions, 'api-tokens:manage')
      ? personalTokenScopeOptions(user.isPlatformAdmin)
      : [],
    sessions: listActiveAccountSessions(identity.userId, identity.sessionId)
  }
}
