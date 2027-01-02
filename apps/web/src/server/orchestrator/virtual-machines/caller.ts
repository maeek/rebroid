import { vmCallerHeaders } from '@rebroid/core/access/headers'
import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import 'server-only'
import { forbiddenError, assertPlatformAdmin } from '@/server/auth/permission-errors'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireAnyFeature, requireFeature } from '@/server/orchestrator/features'
import { hostFeatures } from '@/shared/model/features/host-features'
import { virtualMachineAbilities, type VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

/** Who an orchestrator request is for: the account, and whether it sees every machine or only its own. */
export type VirtualMachineCaller = {
  userId: string
  scope: 'all' | 'owner'
  /** Its groups, which decide the agents it may start machines on. */
  groupIds?: readonly string[]
}

const virtualMachineCallerHeaders = ({ userId, scope, groupIds }: VirtualMachineCaller) => ({
  [vmCallerHeaders.user]: userId,
  [vmCallerHeaders.scope]: scope,
  ...(groupIds?.length && { [vmCallerHeaders.groups]: groupIds.join(',') })
})

/** The request options that say who a call is for. */
export const scoped = (caller: VirtualMachineCaller, signal?: AbortSignal) => ({
  headers: virtualMachineCallerHeaders(caller),
  signal
})

/** The same for a call that may start a machine: the orchestrator refuses a start past the open-machine limit. */
export const scopedToLimit = (caller: VirtualMachineCaller, maxOpenMachines: number | null) => ({
  headers: { ...virtualMachineCallerHeaders(caller), ...runtimeQuotaHeaderValues({ maxOpenApps: maxOpenMachines }) }
})

/** What a read needs: a permission on the machines the account owns, or administrator access. */
type Requirement = Exclude<keyof VirtualMachineAbilities, 'console'> | 'admin'

/**
 * Authorizes a browser-facing read: the signed-in account, the feature flag, then the permission. Administrators
 * read with scope `all`; everyone else only reads machines they own.
 */
export const authorizeVirtualMachines = async (
  requirement: Requirement
): Promise<{
  caller: VirtualMachineCaller
  abilities: VirtualMachineAbilities
  /** The account's open-machine limit, which starts and resumes pass on. */
  maxOpenMachines: number | null
}> => {
  const user = await getCurrentUserContext('api')
  await requireFeature('feature.virtual-machines', 'api')
  const abilities = virtualMachineAbilities(user.permissions, user.isPlatformAdmin)
  if (requirement === 'admin') assertPlatformAdmin(user)
  else if (!abilities[requirement]) throw forbiddenError('You do not have permission to do that.', 'errors.forbidden')
  return {
    caller: { userId: user.ownerUserId, scope: user.isPlatformAdmin ? 'all' : 'owner', groupIds: user.groupIds },
    abilities,
    maxOpenMachines: user.quotas.maxOpenApps
  }
}

/** Authorizes an administrator for the hosts themselves, which are there for virtual machines, Docker or agents. */
export const authorizeHosts = async () => {
  const user = await getCurrentUserContext('api')
  await requireAnyFeature(hostFeatures, 'api')
  assertPlatformAdmin(user)
}
