import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireAdmin } from './authorization'
import { currentOperationActor } from './operation-actor'
import { assertPlatformAdmin } from './permission-errors'
import { userService } from './user'

/**
 * The administrator who acts, in the browser or through an API token. `requireAdmin` takes the browser alone: what must
 * never be possible with a token asks there, such as the rules for tokens, passwords and sessions.
 */
export const requireActingAdmin = async (response?: 'api') => {
  const actor = currentOperationActor()
  if (!actor) return requireAdmin(response)
  const user = await userService.getUserById(actor.ownerUserId)
  if (!user) throw new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
  // The account may have changed since the token was read.
  assertPlatformAdmin(user)
  return user
}
