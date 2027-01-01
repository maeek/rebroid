import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import { isCurrentAccountSession } from './account-sessions'
import type { AccountSessionIdentity } from './session-identity'
import type { StoredUser, UsersFile } from './user-model'

export const assertAdministratorForMutation = (file: UsersFile, identity: AccountSessionIdentity) => {
  const actor = file.users.find(user => user.id === identity.userId)
  if (
    !actor ||
    actor.passwordChangeRequired ||
    !actor.groupIds.includes(administratorsGroupId) ||
    !isCurrentAccountSession(actor, identity)
  ) {
    throw new PublicActionError('Administrator access changed. Sign in again and retry.', {
      messageKey: 'errors.auth.adminAccessChanged',
      code: 'forbidden',
      status: 403
    })
  }
}

/** The owner of a workflow whose step changes accounts or groups. It has no session that could have ended. */
export const assertAdministratorOfWorkflow = (file: UsersFile, ownerUserId: string) => {
  const owner = file.users.find(user => user.id === ownerUserId)
  if (owner && !owner.disabled && !owner.passwordChangeRequired && owner.groupIds.includes(administratorsGroupId))
    return
  throw new PublicActionError('Only administrators can change accounts and groups.', { code: 'forbidden', status: 403 })
}

export const assertCanChangeAdministrator = (
  file: UsersFile,
  user: StoredUser,
  next: Pick<StoredUser, 'disabled' | 'groupIds'>
) => {
  if (user.disabled || !user.groupIds.includes(administratorsGroupId)) return
  if (!next.disabled && next.groupIds.includes(administratorsGroupId)) return
  const hasOtherAdmin = file.users.some(
    account => account.id !== user.id && !account.disabled && account.groupIds.includes(administratorsGroupId)
  )
  if (!hasOtherAdmin) {
    throw new PublicActionError('At least one enabled account must belong to Administrators.', {
      messageKey: 'errors.accounts.lastAdministrator',
      code: 'conflict',
      status: 409
    })
  }
}
