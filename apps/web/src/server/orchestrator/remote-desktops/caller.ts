import 'server-only'
import { getCurrentUser } from '@/server/auth/authorization'
import { forbiddenError } from '@/server/auth/permission-errors'
import { requireFeature } from '@/server/orchestrator/features'
import { remoteDesktopAbilities, type RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

/** Who an orchestrator request is for: the account, and whether it sees every remote desktop or only its own. */
export type RemoteDesktopCaller = { userId: string; scope: 'all' | 'owner' }

export const remoteDesktopCallerHeaders = ({ userId, scope }: RemoteDesktopCaller) => ({
  'x-rebroid-remote-desktop-caller': userId,
  'x-rebroid-remote-desktop-scope': scope
})

/**
 * The signed-in account with one permission on remote desktops. Administrators act with scope `all`; everyone else
 * only on those they saved.
 */
export const authorizeRemoteDesktopAccount = async (requirement: keyof RemoteDesktopAbilities) => {
  const user = await getCurrentUser('api')
  const abilities = remoteDesktopAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!abilities[requirement]) throw forbiddenError('You do not have permission to do that.', 'errors.forbidden')
  const caller: RemoteDesktopCaller = { userId: user.id, scope: user.isPlatformAdmin ? 'all' : 'owner' }
  return { user, caller }
}

/** As `authorizeRemoteDesktopAccount`, and refused with a 404 while the feature is off. */
export const authorizeRemoteDesktops = async (requirement: keyof RemoteDesktopAbilities) => {
  const account = await authorizeRemoteDesktopAccount(requirement)
  await requireFeature('feature.remote-desktops', 'api')
  return account
}
