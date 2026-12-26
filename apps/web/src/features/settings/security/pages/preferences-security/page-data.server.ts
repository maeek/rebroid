import { mfaLocked } from '@/server/auth/account-policy'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readAccountPolicy } from '@/server/persistence/account-policy-repository'
import { listActiveAccountSessions } from '@/server/persistence/account-sessions-repository'
import { listPersonalApiTokens } from '@/server/persistence/api-tokens-repository'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission } from '@/shared/permissions/permissions'
import { mayUseSavedSignIns } from '@/shared/permissions/saved-sign-ins'

export const getPreferencesSecurityPageData = async () => {
  const [user, identity] = await Promise.all([getCurrentUser(), getCurrentSessionIdentity()])
  return {
    mfaEnabled: user.mfaEnabled,
    mfaRequired: mfaLocked(user),
    tokenMaxExpiryDays: readAccountPolicy().apiTokenMaxExpiryDays,
    apiTokens: listPersonalApiTokens(identity.userId),
    savedSignIns:
      mayUseSavedSignIns(user.effectivePermissions, user.isPlatformAdmin) &&
      isFeatureEffective(await loadFeatureFlags(), 'feature.remote-desktops'),
    tokenScopes: hasPermission(user.effectivePermissions, 'api-tokens:manage')
      ? personalTokenScopeOptions(user.isPlatformAdmin)
      : [],
    sessions: listActiveAccountSessions(identity.userId, identity.sessionId)
  }
}
