import { cache } from 'react'
import { AsyncLocalStorage } from 'node:async_hooks'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

const getBrowserUserContext = cache(async (response?: 'api') => {
  const user = response ? await getCurrentUser(response) : await getCurrentUser()
  if (!user.id) throw new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })

  return {
    ownerUserId: user.id,
    isPlatformAdmin: user.isPlatformAdmin,
    permissions: user.effectivePermissions,
    quotas: user.effectiveQuotas
  }
})

// Only the public API dispatcher installs this context after verifying a bearer and its operation scope.
// Browser session/identity APIs remain independent for operations that require an interactive sign-in.
type OperationActor = Awaited<ReturnType<typeof getBrowserUserContext>> & {
  /** The API token that a request came with. Never set for a browser session. */
  tokenId?: string
  /** What that token may do. The dispatcher checked the scope of the operation, but not what a machine needs besides. */
  scopes?: readonly ApiTokenScope[]
}
const operationActor = new AsyncLocalStorage<OperationActor>()

export const withOperationActor = <T>(actor: OperationActor, operation: () => Promise<T>) =>
  operationActor.run(actor, operation)

export const getCurrentUserContext = async (response?: 'api'): Promise<OperationActor> =>
  operationActor.getStore() ?? getBrowserUserContext(response)
