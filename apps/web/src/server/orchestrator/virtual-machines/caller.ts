import 'server-only'
import { forbiddenError, assertPlatformAdmin } from '@/server/auth/permission-errors'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { virtualMachineAbilities, type VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

/** Who an orchestrator request is for: the account, and whether it sees every machine or only its own. */
export type VirtualMachineCaller = { userId: string; scope: 'all' | 'owner' }

const callerUserHeader = 'x-rebroid-vm-user'
const callerScopeHeader = 'x-rebroid-vm-scope'

export const virtualMachineCallerHeaders = ({ userId, scope }: VirtualMachineCaller) => ({
  [callerUserHeader]: userId,
  [callerScopeHeader]: scope
})

/** What a read needs: a permission on the machines the account owns, or administrator access. */
type Requirement = Exclude<keyof VirtualMachineAbilities, 'console'> | 'admin'

type Options = {
  /** Host routes work while the feature is off, so an administrator can add the first remote host. */
  ignoreFeature?: boolean
}

/**
 * Authorizes a browser-facing read: the signed-in account, the feature flag, then the permission. Administrators
 * read with scope `all`; everyone else only reads machines they own.
 */
export const authorizeVirtualMachines = async (
  requirement: Requirement,
  { ignoreFeature = false }: Options = {}
): Promise<{
  caller: VirtualMachineCaller
  abilities: VirtualMachineAbilities
  /** The account's open-machine limit, which starts and resumes pass on. */
  maxOpenMachines: number | null
}> => {
  const user = await getCurrentUserContext('api')
  if (!ignoreFeature) await requireFeature('feature.virtual-machines', 'api')
  const abilities = virtualMachineAbilities(user.permissions, user.isPlatformAdmin)
  if (requirement === 'admin') assertPlatformAdmin(user)
  else if (!abilities[requirement]) throw forbiddenError('You do not have permission to do that.', 'errors.forbidden')
  return {
    caller: { userId: user.ownerUserId, scope: user.isPlatformAdmin ? 'all' : 'owner' },
    abilities,
    maxOpenMachines: user.quotas.maxOpenApps
  }
}
