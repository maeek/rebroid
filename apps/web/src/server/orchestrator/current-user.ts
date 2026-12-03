import { cache } from 'react'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'

export const getCurrentUserContext = cache(async (response?: 'api') => {
  const user = response ? await getCurrentUser(response) : await getCurrentUser()
  if (!user.id) throw new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })

  return {
    ownerUserId: user.id,
    isPlatformAdmin: user.isPlatformAdmin,
    permissions: user.effectivePermissions,
    quotas: user.effectiveQuotas
  }
})
