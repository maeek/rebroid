import 'server-only'
import { getCurrentUser } from '@/server/auth/authorization'
import { forbiddenError } from '@/server/auth/permission-errors'
import { requireFeature } from '@/server/orchestrator/features'
import {
  containerWorkspaceAbilities,
  type ContainerWorkspaceAbilities
} from '@/shared/permissions/container-workspaces'

/** Who an orchestrator request is for: the account, and whether it sees every workspace or only its own. */
export type ContainerWorkspaceCaller = { userId: string; scope: 'all' | 'owner' }

const callerUserHeader = 'x-rebroid-workspace-caller'
const callerScopeHeader = 'x-rebroid-workspace-scope'

export const containerWorkspaceCallerHeaders = ({ userId, scope }: ContainerWorkspaceCaller) => ({
  [callerUserHeader]: userId,
  [callerScopeHeader]: scope
})

/**
 * The signed-in account with one permission on container workspaces. Administrators act with scope `all`; everyone
 * else only on workspaces they own.
 */
export const authorizeWorkspaceAccount = async (requirement: keyof ContainerWorkspaceAbilities) => {
  const user = await getCurrentUser('api')
  const abilities = containerWorkspaceAbilities(user.effectivePermissions, user.isPlatformAdmin)
  if (!abilities[requirement]) throw forbiddenError('You do not have permission to do that.', 'errors.forbidden')
  const caller: ContainerWorkspaceCaller = { userId: user.id, scope: user.isPlatformAdmin ? 'all' : 'owner' }
  return { user, caller, abilities }
}

/** As `authorizeWorkspaceAccount`, and refused with a 404 while the feature is off. */
export const authorizeContainerWorkspaces = async (requirement: keyof ContainerWorkspaceAbilities) => {
  const account = await authorizeWorkspaceAccount(requirement)
  await requireFeature('feature.container-workspaces', 'api')
  return account
}
