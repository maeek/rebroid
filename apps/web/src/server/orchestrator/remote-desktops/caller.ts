import { remoteDesktopCallerHeaders as names } from '@rebroid/core/access/headers'
import 'server-only'
import { getActingUser } from '@/server/auth/acting-user'
import { forbiddenError } from '@/server/auth/permission-errors'
import { requireFeature } from '@/server/orchestrator/features'
import { remoteDesktopAbilities, type RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

/** Who an orchestrator request is for: the account, and whether it sees every remote desktop or only its own. */
export type RemoteDesktopCaller = {
  userId: string
  scope: 'all' | 'owner'
  /** Its groups, which decide the agents it may connect through. */
  groupIds: readonly string[]
}

export const remoteDesktopCallerHeaders = ({ userId, scope, groupIds }: RemoteDesktopCaller) => ({
  [names.user]: userId,
  [names.scope]: scope,
  ...(groupIds.length > 0 && { [names.groups]: groupIds.join(',') })
})

/**
 * The account that acts, with one permission on remote desktops. Administrators act with scope `all`; everyone else
 * only on those they saved.
 */
export const authorizeRemoteDesktopAccount = async (requirement: keyof RemoteDesktopAbilities) => {
  const user = await getActingUser()
  const abilities = remoteDesktopAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!abilities[requirement]) throw forbiddenError('You do not have permission to do that.', 'errors.forbidden')
  const caller: RemoteDesktopCaller = {
    userId: user.id,
    scope: user.isPlatformAdmin ? 'all' : 'owner',
    groupIds: user.groupIds
  }
  return { user, caller }
}

/** As `authorizeRemoteDesktopAccount`, and refused with a 404 while the feature is off. */
export const authorizeRemoteDesktops = async (requirement: keyof RemoteDesktopAbilities) => {
  const account = await authorizeRemoteDesktopAccount(requirement)
  await requireFeature('feature.remote-desktops', 'api')
  return account
}
