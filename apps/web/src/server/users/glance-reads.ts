import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { getUserById } from '@/server/auth/user-queries'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { readAccountActivity } from '@/server/persistence/account-policy-repository'
import { listActiveAccountSessions } from '@/server/persistence/account-sessions-repository'
import { listGroupMembers } from '@/server/persistence/users-repository'
import type { GroupMember, UserGlance } from '@/shared/contracts/account-glance'

/** An account for an administrator, cut down to what the panel beside the list shows. */
export const readUserGlance = async (idParam: string): Promise<UserGlance> => {
  await requireAdmin('api')
  const id = parseRouteInput(routeResourceId, idParam, 'Invalid user.')
  const user = await getUserById(id)
  if (!user) throw new PublicActionError('User not found.', { code: 'not_found', status: 404 })
  const lastActiveAt = readAccountActivity([id]).get(id)
  return {
    isPlatformAdmin: user.isPlatformAdmin,
    // One that is not granted is left out, as in a group: `false` there is a denial.
    effectivePermissions: Object.fromEntries(
      Object.entries(user.effectivePermissions).filter(([, allowed]) => allowed)
    ),
    quotas: user.effectiveQuotas,
    createdAt: user.createdAt,
    lastActiveAt: lastActiveAt === undefined ? null : new Date(lastActiveAt).toISOString(),
    sessions: listActiveAccountSessions(id).map(({ current: _, ...session }) => session)
  }
}

export const readGroupMembers = async (idParam: string): Promise<GroupMember[]> => {
  await requireAdmin('api')
  return listGroupMembers(parseRouteInput(routeResourceId, idParam, 'Invalid group.'))
}
