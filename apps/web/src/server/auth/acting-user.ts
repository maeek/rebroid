import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUser } from './authorization'
import { currentOperationActor } from './operation-actor'
import { getUserById } from './user-queries'

/** The account that acts, in the browser or through an API token, read again because it may have changed since. */
export const getActingUser = async () => {
  const actor = currentOperationActor()
  if (!actor) return getCurrentUser('api')
  const user = await getUserById(actor.ownerUserId)
  if (!user || user.disabled)
    throw new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
  return user
}
