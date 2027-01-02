import { cache } from 'react'
import { getCurrentUser } from '@/server/auth/authorization'
import { currentOperationActor, type OperationActor } from '@/server/auth/operation-actor'
import { PublicActionError } from '@/server/errors/public-action-error'

const getBrowserUserContext = cache(async (response?: 'api') => {
  const user = response ? await getCurrentUser(response) : await getCurrentUser()
  if (!user.id) throw new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })

  return {
    ownerUserId: user.id,
    groupIds: user.groupIds,
    isPlatformAdmin: user.isPlatformAdmin,
    permissions: user.effectivePermissions,
    quotas: user.effectiveQuotas
  }
})

export const getCurrentUserContext = async (response?: 'api'): Promise<OperationActor> =>
  currentOperationActor() ?? getBrowserUserContext(response)
